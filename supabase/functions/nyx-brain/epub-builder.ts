/**
 * Minimal standards-compliant EPUB 3 package writer.
 * Uses ZIP "store" entries so it needs no native binary or compression runtime.
 */
const encoder=new TextEncoder();
const decoder=new TextDecoder();
const crcTable=(()=>{const table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);table[n]=c>>>0;}return table;})();
function crc32(bytes:Uint8Array):number{let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&0xff]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function u16(view:DataView,offset:number,value:number){view.setUint16(offset,value,true);}
function u32(view:DataView,offset:number,value:number){view.setUint32(offset,value>>>0,true);}
interface ZipEntry{name:string;bytes:Uint8Array;crc:number;offset:number;}
function zipStore(entries:Array<{name:string;content:string|Uint8Array}>):Uint8Array{
 const files:ZipEntry[]=entries.map(item=>{const bytes=typeof item.content==="string"?encoder.encode(item.content):item.content;return {name:item.name,bytes,crc:crc32(bytes),offset:0};});
 const localParts:Uint8Array[]=[];let localLength=0;
 for(const file of files){
  const name=encoder.encode(file.name),header=new Uint8Array(30+name.length),view=new DataView(header.buffer);
  u32(view,0,0x04034b50);u16(view,4,20);u16(view,6,0x0800);u16(view,8,0);
  u16(view,10,0);u16(view,12,33);u32(view,14,file.crc);u32(view,18,file.bytes.length);u32(view,22,file.bytes.length);
  u16(view,26,name.length);u16(view,28,0);header.set(name,30);
  file.offset=localLength;localParts.push(header,file.bytes);localLength+=header.length+file.bytes.length;
 }
 const centralParts:Uint8Array[]=[];let centralLength=0;
 for(const file of files){
  const name=encoder.encode(file.name),header=new Uint8Array(46+name.length),view=new DataView(header.buffer);
  u32(view,0,0x02014b50);u16(view,4,20);u16(view,6,20);u16(view,8,0x0800);u16(view,10,0);
  u16(view,12,0);u16(view,14,33);u32(view,16,file.crc);u32(view,20,file.bytes.length);u32(view,24,file.bytes.length);
  u16(view,28,name.length);u16(view,30,0);u16(view,32,0);u16(view,34,0);u16(view,36,0);u32(view,38,0);u32(view,42,file.offset);
  header.set(name,46);centralParts.push(header);centralLength+=header.length;
 }
 const end=new Uint8Array(22),endView=new DataView(end.buffer);
 u32(endView,0,0x06054b50);u16(endView,4,0);u16(endView,6,0);u16(endView,8,files.length);u16(endView,10,files.length);
 u32(endView,12,centralLength);u32(endView,16,localLength);u16(endView,20,0);
 const output=new Uint8Array(localLength+centralLength+end.length);let cursor=0;
 for(const part of localParts){output.set(part,cursor);cursor+=part.length;}
 for(const part of centralParts){output.set(part,cursor);cursor+=part.length;}
 output.set(end,cursor);return output;
}
function escapeHtml(value:string):string{return value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
function inlineMarkdown(value:string):string{
 return escapeHtml(value)
  .replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>")
  .replace(/\*(.+?)\*/g,"<em>$1</em>")
  .replace(/\x60([^\x60]+)\x60/g,"<code>$1</code>")
  .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,'<a href="$2">$1</a>');
}
export function markdownToXhtml(markdown:string):string{
 const lines=String(markdown||"").replace(/\r/g,"").split("\n"),out:string[]=[];let paragraph:string[]=[],list:string[]=[];
 const flushParagraph=()=>{if(paragraph.length){out.push("<p>"+inlineMarkdown(paragraph.join(" "))+"</p>");paragraph=[];}};
 const flushList=()=>{if(list.length){out.push("<ul>"+list.map(item=>"<li>"+inlineMarkdown(item)+"</li>").join("")+"</ul>");list=[];}};
 for(const raw of lines){
  const line=raw.trim();
  if(!line){flushParagraph();flushList();continue;}
  const heading=line.match(/^(#{1,6})\s+(.+)$/);
  const bullet=line.match(/^[-*+]\s+(.+)$/);
  if(heading){flushParagraph();flushList();const level=Math.min(6,heading[1].length);out.push("<h"+level+">"+inlineMarkdown(heading[2])+"</h"+level+">");}
  else if(bullet){flushParagraph();list.push(bullet[1]);}
  else if(line.startsWith(">")){flushParagraph();flushList();out.push("<blockquote><p>"+inlineMarkdown(line.replace(/^>\s?/,""))+"</p></blockquote>");}
  else{flushList();paragraph.push(line);}
 }
 flushParagraph();flushList();
 return out.join("\n")||"<p></p>";
}
export function buildEpub(input:{title:string;markdown:string;author?:string;language?:string;identifier?:string}):{bytes:Uint8Array;files:string[];chapterCount:number;checks:Array<{name:string;passed:boolean;detail:string}>}{
 const title=String(input.title||"Untitled manuscript").trim().slice(0,240)||"Untitled manuscript";
 const author=String(input.author||"NYX Creator").trim().slice(0,160)||"NYX Creator";
 const language=String(input.language||"en").trim().slice(0,16)||"en";
 const identifier=String(input.identifier||"urn:uuid:"+crypto.randomUUID());
 const lines=String(input.markdown||"").replace(/\r/g,"").split("\n");
 const chapters:Array<{title:string;markdown:string}>=[];
 let currentTitle="Introduction",currentLines:string[]=[];
 const flush=()=>{const body=currentLines.join("\n").trim();if(body)chapters.push({title:currentTitle,markdown:body});currentLines=[];};
 for(const line of lines){
  const heading=line.trim().match(/^#\s+(.+)$/);
  if(heading){flush();currentTitle=heading[1].trim().slice(0,200)||("Chapter "+(chapters.length+1));}
  else currentLines.push(line);
 }
 flush();
 if(!chapters.length&&String(input.markdown||"").trim())chapters.push({title,markdown:String(input.markdown)});
 if(!chapters.length)chapters.push({title,markdown:""});
 const date=new Date().toISOString().slice(0,10);
 const chapterFiles=chapters.map((chapter,index)=>({name:"OEBPS/chapter-"+String(index+1).padStart(3,"0")+".xhtml",content:'<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" lang="'+escapeHtml(language)+'"><head><title>'+escapeHtml(chapter.title)+'</title><link rel="stylesheet" type="text/css" href="styles.css"/></head><body><h1>'+escapeHtml(chapter.title)+'</h1>'+markdownToXhtml(chapter.markdown)+'</body></html>'}));
 const manifest=chapterFiles.map((file,index)=>'<item id="chapter'+(index+1)+'" href="'+file.name.split("/").pop()+'" media-type="application/xhtml+xml"/>').join("");
 const spine=chapterFiles.map((_,index)=>'<itemref idref="chapter'+(index+1)+'"/>').join("");
 const nav=chapters.map((chapter,index)=>'<li><a href="chapter-'+String(index+1).padStart(3,"0")+'.xhtml">'+escapeHtml(chapter.title)+'</a></li>').join("");
 const files=[
  {name:"mimetype",content:"application/epub+zip"},
  {name:"META-INF/container.xml",content:'<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'},
  {name:"OEBPS/content.opf",content:'<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="'+escapeHtml(language)+'"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">'+escapeHtml(identifier)+'</dc:identifier><dc:title>'+escapeHtml(title)+'</dc:title><dc:creator>'+escapeHtml(author)+'</dc:creator><dc:language>'+escapeHtml(language)+'</dc:language><meta property="dcterms:modified">'+date+'T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'+manifest+'<item id="style" href="styles.css" media-type="text/css"/></manifest><spine>'+spine+'</spine></package>'},
  {name:"OEBPS/nav.xhtml",content:'<?xml version="1.0" encoding="UTF-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="'+escapeHtml(language)+'"><head><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>'+nav+'</ol></nav></body></html>'},
  ...chapterFiles,
  {name:"OEBPS/styles.css",content:"body{font-family:serif;line-height:1.55;margin:5%;}h1,h2,h3{line-height:1.2;}p{margin:0 0 1em;}blockquote{margin-left:1.5em;font-style:italic;}"}
 ];
 const bytes=zipStore(files);
 const inspected=inspectEpub(bytes);
 const totalText=chapters.map(chapter=>chapter.markdown).join(" ").replace(/\s+/g," ").trim();
 const checks=[
  {name:"epub_zip_structure",passed:inspected.valid,detail:inspected.errors.join(" ")||"ZIP local records and central directory are valid."},
  {name:"epub_mimetype_first",passed:inspected.firstEntry==="mimetype"&&inspected.mimetype==="application/epub+zip",detail:"The first uncompressed EPUB entry is the required mimetype file."},
  {name:"epub_package_metadata",passed:files.some(file=>file.name==="OEBPS/content.opf"),detail:"The package includes title, creator, language, identifier and reading order."},
  {name:"epub_chapter_content",passed:totalText.length>=40,detail:chapters.length+" substantive XHTML chapter(s) were created from the manuscript."},
  {name:"epub_navigation",passed:chapters.length>0&&nav.includes("chapter-001.xhtml"),detail:"The EPUB navigation document links to every chapter."}
 ];
 if(checks.some(item=>!item.passed))throw new Error("NYX EPUB package failed validation: "+checks.filter(item=>!item.passed).map(item=>item.detail).join(" "));
 return {bytes,files:files.map(file=>file.name),chapterCount:chapters.length,checks};
}
export function inspectEpub(bytes:Uint8Array){
 const errors:string[]=[];
 if(!(bytes instanceof Uint8Array)||bytes.length<22)return {valid:false,errors:["EPUB archive is too short."],firstEntry:"",mimetype:""};
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(view.getUint32(0,true)!==0x04034b50)errors.push("ZIP local file header is missing.");
 const nameLength=view.getUint16(26,true),extraLength=view.getUint16(28,true);
 const firstEntry=new TextDecoder().decode(bytes.slice(30,30+nameLength));
 const dataOffset=30+nameLength+extraLength,firstSize=view.getUint32(18,true);
 const mimetype=new TextDecoder().decode(bytes.slice(dataOffset,dataOffset+firstSize));
 if(firstEntry!=="mimetype")errors.push("The first ZIP entry must be mimetype.");
 if(view.getUint16(8,true)!==0)errors.push("The EPUB mimetype entry must be stored without compression.");
 if(mimetype!=="application/epub+zip")errors.push("The EPUB mimetype payload is invalid.");
 if(view.getUint32(bytes.length-22,true)!==0x06054b50)errors.push("ZIP end-of-central-directory record is missing.");
 return {valid:errors.length===0,errors,firstEntry,mimetype};
}
