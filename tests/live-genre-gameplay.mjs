import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const appUrl = process.env.NYX_E2E_APP_URL || "https://nyx-creative--universe.pages.dev";
const genres = [
  { genre:"racing", title:"Coastal Velocity", mode:"racing", text:"Create a racing game called Coastal Velocity. I am a rookie driver in a coastal championship. Build playable races with laps, drifting, rival drivers, boost, pit repairs and championship progression. Build the actual game now.", signals:["lap","drift","boost","rival"] },
  { genre:"role-playing", title:"Ashes of the Crown", mode:"role-playing", text:"Create a fantasy RPG called Ashes of the Crown. I am an exiled healer uniting rival kingdoms. Build quests, branching dialogue, inventory, character progression, companions and consequential choices into a playable game. Build it now.", signals:["quest","dialogue","inventory","companion"] },
  { genre:"rhythm", title:"Neon Pulse", mode:"rhythm", text:"Create a rhythm game called Neon Pulse. I am a street performer in a citywide music tournament. Build playable timed note hits, beat patterns, combo scoring, song difficulty, accuracy feedback and unlockable tracks. Build it now.", signals:["beat","note","combo","accuracy"] },
  { genre:"city-building simulation", title:"Harbor City", mode:"city-builder", text:"Create a city-building simulation called Harbor City. I am the mayor rebuilding a storm-damaged coastal town. Build playable zoning, housing, roads, power and water utilities, budgets, citizen needs and long-term city growth. Build it now.", signals:["zoning","housing","road","budget"] },
  { genre:"platformer", title:"Skybound Relics", mode:"platformer", text:"Create a platformer called Skybound Relics. I am an explorer crossing floating ruins to recover an ancient compass. Build jumping, moving platforms, hazards, checkpoints, collectible relics and a final traversal challenge. Build it now.", signals:["jump","platform","hazard","checkpoint"] },
  { genre:"wilderness survival", title:"Last Light: North Range", mode:"survival", text:"Create a wilderness survival game called Last Light: North Range. I am a stranded field researcher in a frozen mountain wilderness. Build gathering, crafting, hunger and thirst, shelter, changing weather and dangerous wildlife. I must repair a radio and signal for rescue. Build it now.", signals:["craft","hunger","thirst","shelter"] },
  { genre:"disaster rescue", title:"After the Flood", mode:"rescue", text:"Create a disaster rescue game called After the Flood. I lead an emergency response team in a flooded town. Build survivor searches, triage, evacuation routes, limited equipment, rising water, time pressure and extraction to safe zones. Build it now.", signals:["survivor","triage","evacuation","extraction"] },
  { genre:"thriller", title:"The Last Witness", mode:"thriller", text:"Create a suspense thriller called The Last Witness. I am an investigative journalist carrying evidence against a criminal network. Build surveillance, suspicion, evidence collection, timed decisions, pursuit, safe-house choices and branching consequences. Build it now.", signals:["surveillance","evidence","pursuit","suspicion"] },
  { genre:"detective mystery", title:"Murder at Blackwater Pier", mode:"investigation", text:"Create a detective mystery called Murder at Blackwater Pier. I am a detective investigating a locked-room murder. Build crime-scene clues, suspect interviews, alibis, deduction, evidence-board connections and a final accusation. Build it now.", signals:["clue","suspect","alibi","deduction"] },
  { genre:"stealth infiltration", title:"Silent Protocol", mode:"stealth", text:"Create a stealth infiltration game called Silent Protocol. I am an operative entering a secure research facility to retrieve stolen data without raising an alarm. Build patrols, line of sight, sound detection, concealment, security systems, alternate routes and extraction. Avoid direct-combat gameplay. Build it now.", signals:["patrol","noise","concealment","security"] }
];

test("real NYX app builds and accepts gameplay input across ten genres", { timeout: 58 * 60 * 1000 }, async () => {
  const browser = await chromium.launch({ headless:true });
  const context = await browser.newContext({ viewport:{width:390,height:844}, deviceScaleFactor:1, isMobile:true, hasTouch:true });
  const page = await context.newPage();
  const browserErrors = [];
  page.on("pageerror", error => browserErrors.push(error.message));
  page.on("console", message => { if(message.type()==="error") browserErrors.push(message.text()); });
  try {
    const client = createClient("https://wjlhqrzaihtsuhuyqcau.supabase.co", "sb_publishable__cbyLAN0G1m0JbC_uGg5tw_zabom7HQ");
    const {data,error} = await client.auth.signInAnonymously();
    assert.ok(data?.session?.access_token, "NYX anonymous test sign-in failed: " + (error?.message || ""));
    await page.addInitScript(({key,session}) => {
      if(window.top===window) { try { localStorage.setItem(key,JSON.stringify(session)); } catch {} }
    }, {key:"sb-wjlhqrzaihtsuhuyqcau-auth-token",session:data.session});
    const results=[];
    for(let index=0; index<genres.length; index++) {
      const item=genres[index];
      if(index>0) await page.waitForTimeout(20000);
      await page.goto(appUrl,{waitUntil:"domcontentloaded",timeout:90000});
      const studios=page.locator(".nyx-bottom-nav button").filter({hasText:/^Studios$/i});
      await studios.waitFor({state:"visible",timeout:30000});
      await studios.click();
      await page.getByRole("heading",{name:"Creative Studios"}).waitFor({state:"visible",timeout:30000});
      await page.locator(".nyx-studio-grid .nyx-studio-card").filter({hasText:"Game Creation"}).click({timeout:30000});
      const composer=page.locator(".nyx-chat-composer textarea").first();
      await composer.waitFor({state:"visible",timeout:30000});
      await composer.fill(item.text);
      const before=await page.locator(".nyx-chat-message.assistant").count();
      await page.locator(".nyx-chat-composer button[type='submit']").click();
      const reply=await page.waitForFunction(count=>{
        const nodes=[...document.querySelectorAll(".nyx-chat-message.assistant")];
        const body=document.body?.innerText||"";
        return (nodes.length>count&&!document.querySelector(".nyx-chat-typing")) || /NYX CORE request failed:|no connected studio executor/i.test(body);
      },before,{timeout:180000}).then(async()=>{
        const nodes=page.locator(".nyx-chat-message.assistant");
        return (await nodes.count())>before ? nodes.last().innerText() : (await page.locator("body").innerText()).slice(-1200);
      });
      assert.doesNotMatch(reply,/NYX CORE request failed:|no connected studio executor/i,item.genre+": NYX rejected the creator request.");
      await page.waitForFunction(()=>{
        const w=document.querySelector(".nyx-game-workspace");
        const f=w?.querySelector("iframe.nyx-game-preview");
        return Boolean(w&&f&&f.srcdoc.length>500&&w.querySelector('[aria-label="Manual playtest confirmation"]'));
      },null,{timeout:240000}).catch(()=>{});
      const workspace=page.locator(".nyx-game-workspace");
      assert.equal(await workspace.count()>0,true,item.genre+": NYX did not mount the actual Game Production workspace.");
      const iframe=workspace.locator("iframe.nyx-game-preview");
      assert.ok(await iframe.count()>0,item.genre+": generated game preview iframe is missing.");
      const source=await iframe.evaluate(el=>el.srcdoc);
      assert.ok(source.length>500,item.genre+": generated game source is empty.");
      assert.ok(source.includes(item.title),item.genre+": creator's game identity was lost.");
      assert.ok(source.toLowerCase().includes(item.mode.toLowerCase()),item.genre+": generated preview is missing the expected genre-specific engine mode ("+item.mode+").");
      const frame=page.frameLocator(".nyx-game-workspace iframe.nyx-game-preview");
      await frame.locator("body").waitFor({state:"visible",timeout:30000});
      const bodyBefore=await frame.locator("body").innerText();
      assert.ok(bodyBefore.length>40,item.genre+": game preview rendered no usable interface.");
      assert.ok(await frame.locator("canvas,button,[role=button],input,select").count()>0,item.genre+": no interactive gameplay surface was rendered.");
      await page.evaluate(()=>{
        window.__nyxGenreGameEvents=[];
        window.addEventListener("message",event=>{
          const type=event.data?.type;
          if(typeof type==="string"&&type.startsWith("NYX_GAME_")) window.__nyxGenreGameEvents.push(type);
        });
      });
      const buttonTexts=await frame.locator("button:visible").allTextContents();
      const actionIndex=buttonTexts.findIndex(value=>!/(restart|pause|resume|full screen)/i.test(value));
      if(actionIndex>=0) await frame.locator("button:visible").nth(actionIndex).click();
      else {
        const canvas=frame.locator("canvas").first();
        if(await canvas.count()) { const box=await canvas.boundingBox(); if(box) await canvas.click({position:{x:Math.max(5,Math.floor(box.width/2)),y:Math.max(5,Math.floor(box.height/2))}}); }
        await frame.locator("body").press("ArrowRight").catch(()=>{});
      }
      await page.waitForTimeout(900);
      const bodyAfter=await frame.locator("body").innerText();
      const eventTypes=await page.evaluate(()=>window.__nyxGenreGameEvents||[]);
      const interactionObserved=eventTypes.length>0||bodyAfter!==bodyBefore;
      assert.ok(interactionObserved,item.genre+": visible game did not produce an observable response to player input.");
      const manualConfirmation=workspace.locator('[aria-label="Manual playtest confirmation"]');
      assert.ok(await manualConfirmation.isVisible(),item.genre+": creator manual-playtest gate disappeared.");
      results.push({genre:item.genre,title:item.title,previewBytes:source.length,visibleButtons:buttonTexts.length,interactionObserved,eventTypes:[...new Set(eventTypes)],manualPlaytestStillRequiresCreatorConfirmation:true});
    }
    assert.deepEqual(browserErrors,[],"Browser errors during ten-genre live gameplay test: "+browserErrors.join("\n"));
    console.log(JSON.stringify({result:"TEN_GENRES_LIVE_APP_GAMEPLAY_INPUT_CHECKED",results},null,2));
  } catch(error) {
    try {
      const fs=await import("node:fs/promises");
      await page.screenshot({path:"/tmp/nyx-live-genres-failure.png",fullPage:true});
      await fs.writeFile("/tmp/nyx-live-genres-failure.json",JSON.stringify({error:String(error?.stack||error),url:page.url(),browserErrors,bodyText:await page.locator("body").innerText().catch(()=>"")},null,2),"utf8");
    } catch {}
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
});
