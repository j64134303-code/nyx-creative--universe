import test from "node:test";
import assert from "node:assert/strict";
import { createGameLanHost, createGameLanGuest } from "./GameLanMultiplayer.js";

class FakeChannel {
  readyState = "connecting";
  sent = [];
  send(value) { this.sent.push(value); }
  close() { this.readyState = "closed"; }
}
class FakePeer {
  static peers = [];
  constructor(config) { this.config=config;this.iceGatheringState="complete";this.connectionState="connected";this.listeners={};this.localDescription=null;this.channel=new FakeChannel();FakePeer.peers.push(this); }
  createDataChannel() { return this.channel; }
  async createOffer() { return {type:"offer",sdp:"fake-offer"}; }
  async createAnswer() { return {type:"answer",sdp:"fake-answer"}; }
  async setLocalDescription(value) { this.localDescription=value; }
  async setRemoteDescription(value) { this.remoteDescription=value;if(value.type==="offer")this.ondatachannel?.({channel:this.channel}); }
  addEventListener(name,fn) { this.listeners[name]=fn; }
  removeEventListener(name) { delete this.listeners[name]; }
  close() {}
}

test("LAN host creates an ICE-complete offer without public STUN/TURN services", async () => {
  FakePeer.peers=[];
  const host=await createGameLanHost({RTCPeerConnectionImpl:FakePeer});
  const offer=JSON.parse(await host.createOffer());
  assert.equal(offer.type,"offer");
  assert.deepEqual(FakePeer.peers[0].config,{iceServers:[]});
  host.close();
});

test("LAN guest accepts a host offer and returns a copyable answer", async () => {
  FakePeer.peers=[];
  const guest=await createGameLanGuest({offer:JSON.stringify({type:"offer",sdp:"host-offer"}),RTCPeerConnectionImpl:FakePeer});
  assert.deepEqual(JSON.parse(guest.answer),{type:"answer",sdp:"fake-answer"});
  guest.close();
});

test("LAN transport relays bounded messages and rejects invalid signals", async () => {
  const host=await createGameLanHost({RTCPeerConnectionImpl:FakePeer});
  assert.throws(()=>host.send({text:"hello"}),/LAN_CHANNEL_NOT_OPEN/);
  await assert.rejects(createGameLanGuest({offer:"not-json",RTCPeerConnectionImpl:FakePeer}),/INVALID_LAN_SIGNAL/);
  host.close();
});

test("LAN host and guest can exchange bounded game input packets after the channel opens", async () => {
  FakePeer.peers=[];
  const received=[];
  const host=await createGameLanHost({RTCPeerConnectionImpl:FakePeer});
  await host.createOffer();
  const hostChannel=FakePeer.peers[0].channel;
  hostChannel.readyState="open";
  host.send({type:"input",playerId:"lan-host",keys:["w"]});
  assert.deepEqual(JSON.parse(hostChannel.sent[0]),{type:"input",playerId:"lan-host",keys:["w"]});
  const guest=await createGameLanGuest({offer:JSON.stringify({type:"offer",sdp:"host-offer"}),RTCPeerConnectionImpl:FakePeer,onMessage:value=>received.push(value)});
  const guestChannel=FakePeer.peers[1].channel;
  guestChannel.readyState="open";
  guest.send({type:"input",playerId:"lan-guest",keys:["ArrowUp"]});
  guestChannel.onmessage({data:JSON.stringify({type:"input",playerId:"lan-host",keys:["d"]})});
  assert.deepEqual(received,[{type:"input",playerId:"lan-host",keys:["d"]}]);
  host.close();guest.close();
});
