function readAscii(bytes, offset, length) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function parseWav(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 44 || readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") {
    throw new Error("The voice provider returned an invalid WAV file.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12, format = null, data = null;
  while (offset + 8 <= bytes.length) {
    const id = readAscii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8, end = start + size;
    if (end > bytes.length) throw new Error("The generated WAV file is truncated.");
    if (id === "fmt ") format = { bytes: bytes.slice(start, end), audioFormat: view.getUint16(start, true), channels: view.getUint16(start + 2, true), sampleRate: view.getUint32(start + 4, true), bitsPerSample: view.getUint16(start + 14, true) };
    if (id === "data") data = { start, size, sizeOffset: offset + 4, header: bytes.slice(0, start) };
    offset = end + (size % 2);
  }
  if (!format || !data) throw new Error("The generated WAV file is missing its audio format or samples.");
  return { bytes, format, data };
}

export function combineWavFiles(inputs) {
  if (!Array.isArray(inputs) || inputs.length === 0) throw new Error("Generate at least one audiobook audio segment first.");
  const parsed = inputs.map(parseWav);
  const first = parsed[0];
  for (const item of parsed.slice(1)) {
    const a = first.format, b = item.format;
    if (a.audioFormat !== b.audioFormat || a.channels !== b.channels || a.sampleRate !== b.sampleRate || a.bitsPerSample !== b.bitsPerSample) {
      throw new Error("These audio segments use different WAV formats and cannot be joined without resampling.");
    }
  }
  const totalData = parsed.reduce((sum, item) => sum + item.data.size, 0);
  const header = first.data.header.slice();
  const output = new Uint8Array(header.length + totalData);
  output.set(header, 0);
  let cursor = header.length;
  for (const item of parsed) {
    output.set(item.bytes.subarray(item.data.start, item.data.start + item.data.size), cursor);
    cursor += item.data.size;
  }
  const view = new DataView(output.buffer);
  view.setUint32(4, output.length - 8, true);
  view.setUint32(first.data.sizeOffset, totalData, true);
  return new Blob([output], { type: "audio/wav" });
}

export function decodeBase64Audio(value) {
  if (typeof atob !== "function") throw new Error("This browser cannot decode the generated audio.");
  const binary = atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Split narration at sentence boundaries while keeping every provider request within its character limit. */
export function splitNarrationText(value, maxCharacters=2800) {
  const text=String(value||"").trim(),limit=Math.max(200,Math.min(3000,Number(maxCharacters)||2800));
  if(!text)return [];
  const sentences=text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[text];
  const chunks=[];let current="";
  const pushLong=(sentence)=>{
    let remaining=sentence.trim();
    while(remaining.length>limit){
      let cut=remaining.lastIndexOf(" ",limit);
      if(cut<Math.floor(limit*.55))cut=limit;
      chunks.push(remaining.slice(0,cut).trim());remaining=remaining.slice(cut).trim();
    }
    return remaining;
  };
  for(const sentence of sentences){
    const part=sentence.trim();if(!part)continue;
    if(part.length>limit){
      if(current){chunks.push(current);current="";}
      const remainder=pushLong(part);if(remainder)current=remainder;
      continue;
    }
    if(!current)current=part;
    else if((current+" "+part).length<=limit)current+=" "+part;
    else{chunks.push(current);current=part;}
  }
  if(current)chunks.push(current);
  return chunks;
}
