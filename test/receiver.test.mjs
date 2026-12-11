// Runs index.html in Chrome with a stand-in for the Cast framework, and plays the phone: a second
// RTCPeerConnection in the same page that sends a moving picture. Checks the messages and that video arrives.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CHROME = process.env.CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
const NS = 'urn:x-cast:com.mirrora.webrtc';
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

// The Cast framework, reduced to what the receiver uses. `window.tv` is the test's handle on it.
const fakeCast = `
window.tv = { sent: [], listeners: {}, events: {}, senders: ['phone-1'], closed: false, options: null };
window.close = () => { tv.closed = true; };
window.cast = { framework: {
  system: { EventType: { SENDER_CONNECTED: 'senderconnected', SENDER_DISCONNECTED: 'senderdisconnected' }, MessageType: { JSON: 'JSON' } },
  CastReceiverOptions: function () {},
  CastReceiverContext: { getInstance: () => ({
    addCustomMessageListener: (ns, fn) => { tv.listeners[ns] = fn; },
    addEventListener: (type, fn) => { tv.events[type] = fn; },
    sendCustomMessage: (ns, to, message) => { tv.sent.push({ ns, to, message: JSON.parse(JSON.stringify(message)) }); },
    getSenders: () => tv.senders.map((id) => ({ id })),
    start: (options) => { tv.options = options; },
  }) },
} };
// From the phone to the receiver, as the framework delivers it.
tv.deliver = (from, data) => tv.listeners['${NS}']({ senderId: from, data });
tv.take = (type, to) => { const i = tv.sent.findIndex((m) => m.message.type === type && (!to || m.to === to)); return i < 0 ? null : tv.sent.splice(i, 1)[0]; };
tv.wait = async (type, to, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const m = tv.take(type, to); if (m) return m; await new Promise((r) => setTimeout(r, 50)); } return null; };
// The phone: offers a canvas animation, applies the answer, trades candidates both ways.
tv.phone = async (from, session) => {
  const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180;
  const g = canvas.getContext('2d'); let n = 0;
  const timer = setInterval(() => { g.fillStyle = 'hsl(' + (n++ * 7 % 360) + ',90%,50%)'; g.fillRect(0, 0, 320, 180); }, 33);
  const pc = new RTCPeerConnection({ iceServers: [] });
  canvas.captureStream(30).getTracks().forEach((t) => pc.addTrack(t));
  pc.onicecandidate = (e) => { if (e.candidate) tv.deliver(from, { type: 'candidate', candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex, session }); };
  const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
  tv.deliver(from, { type: 'offer', sdp: offer.sdp, session });
  const answer = await tv.wait('answer', from);
  if (!answer) return { error: 'no answer' };
  await pc.setRemoteDescription({ type: 'answer', sdp: answer.message.sdp });
  const pump = setInterval(() => { let c; while ((c = tv.take('candidate', from))) { tv.lastCandidate = c.message; pc.addIceCandidate(c.message).catch(() => {}); } }, 50);
  const end = Date.now() + 10000;
  while (Date.now() < end && pc.connectionState !== 'connected') await new Promise((r) => setTimeout(r, 100));
  tv.phonePc = pc; tv.stopPhone = () => { clearInterval(timer); clearInterval(pump); pc.close(); };
  return { state: pc.connectionState, answerSession: answer.message.session, candidateSession: (tv.lastCandidate || {}).session };
};
`;

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.route('**/*', (route) => {
  const url = route.request().url();
  if (url.includes('cast_receiver_framework.js')) return route.fulfill({ contentType: 'text/javascript', body: fakeCast });
  if (url.startsWith('https://receiver.test/')) return route.fulfill({ contentType: 'text/html', body: html });
  return route.abort();
});
await page.goto('https://receiver.test/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const view = () => page.evaluate(() => ({
  panel: !document.getElementById('panel').hidden, title: document.getElementById('title').textContent,
  video: !document.getElementById('video').hidden, width: document.getElementById('video').videoWidth,
  paused: !document.getElementById('paused').hidden,
}));

const options = await page.evaluate(() => ({ ns: tv.options && tv.options.customNamespaces, idle: tv.options && tv.options.disableIdleTimeout }));
check('Starts the Cast context with our JSON channel and no idle timeout', options.ns?.[NS] === 'JSON' && options.idle === true, JSON.stringify(options));
let v = await view();
check('Shows "Ready" while waiting', v.panel && v.title === 'Ready' && !v.video, JSON.stringify(v));

await page.evaluate(() => tv.events.senderconnected({ senderId: 'phone-1' }));
check('Says ready when a phone connects', !!(await page.evaluate(() => tv.take('ready', 'phone-1'))));
await page.evaluate(() => tv.deliver('phone-1', { type: 'hello' }));
check('Says ready again on hello', !!(await page.evaluate(() => tv.wait('ready', 'phone-1', 2000))));

const first = await page.evaluate(() => tv.phone('phone-1', 4));
check('Answers the offer and connects, numbering its answer and candidates like the offer', first.state === 'connected' && first.answerSession === 4 && first.candidateSession === 4, JSON.stringify(first));
let frames = 0;
for (let i = 0; i < 40 && frames < 10; i++) { await sleep(250); frames = await page.evaluate(() => document.getElementById('video').getVideoPlaybackQuality().totalVideoFrames); }
v = await view();
check('The phone\'s picture plays full screen', frames >= 10 && v.video && !v.panel && v.width === 320, `${frames} frames, ${JSON.stringify(v)}`);

await page.evaluate(() => tv.deliver('phone-1', { type: 'state', paused: true })); await sleep(300);
check('Shows "paused" when the phone locks', (await view()).paused);
await page.evaluate(() => tv.deliver('phone-1', { type: 'state', paused: false })); await sleep(300);
check('…and hides it again', !(await view()).paused);

await page.evaluate(() => { tv.deliver('intruder', { type: 'bye' }); tv.deliver('intruder', { type: 'state', paused: true }); }); await sleep(400);
v = await view();
check('Another sender can\'t steer the session', v.video && !v.paused, JSON.stringify(v));
await page.evaluate(() => tv.deliver('phone-1', { type: 'candidate', candidate: 'candidate:1 1 udp 1 10.9.9.9 9 typ host', sdpMid: '0', sdpMLineIndex: 0, session: 3 })); await sleep(300);
check('A candidate numbered for an earlier attempt is ignored', (await view()).video && errors.length === 0, errors.join(' / '));

// A new offer (the phone reconnected) replaces the session.
await page.evaluate(() => tv.stopPhone());
const second = await page.evaluate(() => tv.phone('phone-1', 5));
frames = 0;
for (let i = 0; i < 40 && frames < 10; i++) { await sleep(250); frames = await page.evaluate(() => document.getElementById('video').getVideoPlaybackQuality().totalVideoFrames); }
check('A new offer replaces the session and plays', second.state === 'connected' && second.answerSession === 5 && frames >= 10 && (await view()).video, `${JSON.stringify(second)}, ${frames} frames`);

await page.evaluate(() => tv.deliver('phone-1', { type: 'bye' })); await sleep(400);
v = await view();
check('Bye: back to "Ready"', v.panel && v.title === 'Ready' && !v.video, JSON.stringify(v));

await page.evaluate(() => tv.deliver('phone-1', { type: 'nonsense' }));
await page.evaluate(() => tv.deliver('phone-1', null));
await page.evaluate(() => tv.deliver('phone-1', { type: 'offer' })); await sleep(300);
check('Nonsense is ignored without errors', errors.length === 0 && (await view()).title === 'Ready', errors.join(' / '));

await page.evaluate(() => { tv.stopPhone(); tv.senders = []; tv.events.senderdisconnected({ senderId: 'phone-1' }); }); await sleep(200);
check('Closes when the last phone leaves, giving the TV back', await page.evaluate(() => tv.closed));

await browser.close();
const failed = results.filter((ok) => !ok).length;
console.log(`== ${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
