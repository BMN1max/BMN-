/* BMN New Year film: a ~17 second cinematic shown once on New Year's Eve / New Year's Day.
 *
 *   poster  -> "Play with sound" (one tap: phones only allow sound after a tap)
 *   film    -> letterbox, grain, slow camera push, kinetic captions, a spoken voice-over, a risers/whoosh/boom/pad sound design, a 2027 fly-through
 *              with shockwave + lens streak, then fireworks that are timed to bass hits and crackles
 *   end     -> the glass card (live countdown to the device's midnight before 00:00, "Welcome" after) with a button to continue
 *
 * Everything is generated on the device: the SOUND is synthesised with Web Audio (no audio files, no network), the VOICE is the phone's own text-to-speech
 * (iPhone: Siri/Enhanced voices if installed; its quality and exact timing depend on the voices installed on that phone), captions always show what is said.
 * Nothing is sent anywhere. Respects "reduce motion" (goes straight to the still card). Pauses fireworks when the tab is hidden, stops all audio/speech when
 * closed. Reversible: delete the <script> tag. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.BMNNewYear) return;
  var KEY = 'bmn.newyear.film.seen.';
  var DUR = 17;                       /* film length in seconds */
  var V = null, cv = null, cx = null, raf = 0, tmr = 0, parts = [], rockets = [], motes = [], last = 0, nextLaunch = 0, state = null, openOpts = {};
  var film = null;                    /* { t0, ev:[], i, ctx, stop, muted, speech:[] } while playing */

  function nowD() { return openOpts.now ? new Date(openOpts.now()) : new Date(); }
  function reduced() { try { return W.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } }
  /* only the phone's own 'reduce motion' setting skips the film; the app's low-power mode (on by default on Android) does not, see immune() */
  function calm() { return reduced(); }
  function ios() { return D.documentElement.getAttribute('data-bmn-glass-tier') === 'ios'; }
  function ls(k, v) { try { if (v === undefined) return W.localStorage.getItem(k); W.localStorage.setItem(k, v); } catch (_) {} return null; }
  function info(d) {
    var y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    if (m === 11 && day === 31) return { year: y + 1, before: true, target: new Date(y + 1, 0, 1, 0, 0, 0) };
    if (m === 0 && (day === 1 || day === 2)) return { year: y, before: false, target: new Date(y, 0, 1, 0, 0, 0) };
    return null;
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function yearNow() { var d = nowD(), inf = info(d); return inf ? inf.year : (openOpts.year || d.getFullYear() + (d.getMonth() === 11 ? 1 : 0)); }
  function isBefore() { var d = nowD(), inf = info(d); return !!(inf && inf.before && d < inf.target); }
  function words(n) { var o = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], t = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']; return n < 20 ? o[n] : t[Math.floor(n / 10)] + (n % 10 ? '-' + o[n % 10] : ''); }
  function spoken(y) { var n = y % 100, c = Math.floor(y / 100); return y >= 2000 && y < 2010 ? 'two thousand' + (n ? ' and ' + words(n) : '') : words(c) + ' ' + (n < 10 ? (n ? 'oh ' + words(n) : 'hundred') : words(n)); }

  /* ================== THE SCRIPT (seconds) ================== */
  function script(y) {
    var yy = spoken(y);
    return {
      vo: [
        { t: 1.0, say: 'Another year.', cap: 'Another year.' },
        { t: 2.7, say: 'Written by you.', cap: 'Written by you.' },
        { t: 6.9, say: (isBefore() ? 'Get ready for ' : 'Welcome to ') + yy + '.', cap: (isBefore() ? 'Get ready for ' : 'Welcome to ') + y + '.' },
        { t: 10.9, say: 'Happy New Year, B. M. N.', cap: 'Happy New Year, BMN.' }
      ],
      impact: 6.4,
      ticks: [4.3, 4.8, 5.25, 5.65, 5.98],
      bursts: [[8.9, .22, .30], [9.7, .74, .26], [10.3, .5, .2], [11.0, .16, .4], [11.5, .84, .36], [12.2, .5, .28], [12.9, .3, .22], [13.3, .7, .3]],
      end: 14.3
    };
  }

  /* ================== SOUND DESIGN (Web Audio, synthesised) ================== */
  function noiseBuf(ctx, secs) { var n = Math.max(1, Math.floor(ctx.sampleRate * secs)), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; return b; }
  function impulse(ctx, secs, decay) { var n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(2, n, ctx.sampleRate); for (var c = 0; c < 2; c++) { var d = b.getChannelData(c); for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); } return b; }

  /* builds the whole sound bed on `ctx`, starting at ctx time t0. Returns { master, analyser, duck(t,dur) }. Used live and for the offline preview render. */
  function score(ctx, t0, S, withVoiceDuck) {
    var comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = .004; comp.release.value = .25;
    var master = ctx.createGain(); master.gain.value = .82; comp.connect(master);
    var an = null; try { an = ctx.createAnalyser(); an.fftSize = 1024; master.connect(an); } catch (_) {}
    master.connect(ctx.destination);
    var music = ctx.createGain(); music.gain.value = 1; music.connect(comp);              /* drone + pad + sparkle (ducked under the voice) */
    var fx = ctx.createGain(); fx.gain.value = 1; fx.connect(comp);                          /* whooshes, booms, fireworks */
    var conv = ctx.createConvolver(); conv.buffer = impulse(ctx, 2.8, 2.6); var rev = ctx.createGain(); rev.gain.value = .34; conv.connect(rev); rev.connect(comp);
    function send(node, amt) { var g = ctx.createGain(); g.gain.value = amt; node.connect(g); g.connect(conv); }
    var NB = noiseBuf(ctx, 3);
    function A(t) { return t0 + t; }

    function noiseSrc(t, dur) { var s = ctx.createBufferSource(); s.buffer = NB; s.loop = true; s.start(A(t), Math.random() * 1.5); s.stop(A(t + dur + .05)); return s; }
    function whoosh(t, dur, f0, f1, gain, pan0, pan1) {
      var s = noiseSrc(t, dur), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4; bp.frequency.setValueAtTime(f0, A(t)); bp.frequency.exponentialRampToValueAtTime(f1, A(t + dur));
      var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, A(t)); g.gain.exponentialRampToValueAtTime(gain, A(t + dur * .55)); g.gain.exponentialRampToValueAtTime(0.0001, A(t + dur));
      var out = g; try { var p = ctx.createStereoPanner(); p.pan.setValueAtTime(pan0 || 0, A(t)); p.pan.linearRampToValueAtTime(pan1 || 0, A(t + dur)); g.connect(p); out = p; } catch (_) {}
      s.connect(bp); bp.connect(g); out.connect(fx); send(out, .5);
    }
    function boom(t, gain) {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(120, A(t)); o.frequency.exponentialRampToValueAtTime(36, A(t + .9));
      var g = ctx.createGain(); g.gain.setValueAtTime(gain, A(t)); g.gain.exponentialRampToValueAtTime(0.0001, A(t + 2.0)); o.connect(g); g.connect(fx); o.start(A(t)); o.stop(A(t + 2.1)); send(g, .35);
      var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.setValueAtTime(240, A(t)); o2.frequency.exponentialRampToValueAtTime(70, A(t + .35));   /* audible on phone speakers */
      var g2 = ctx.createGain(); g2.gain.setValueAtTime(gain * .5, A(t)); g2.gain.exponentialRampToValueAtTime(0.0001, A(t + .6)); o2.connect(g2); g2.connect(fx); o2.start(A(t)); o2.stop(A(t + .7));
      var n = noiseSrc(t, 2.4), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(5000, A(t)); lp.frequency.exponentialRampToValueAtTime(300, A(t + 1.6));
      var gn = ctx.createGain(); gn.gain.setValueAtTime(gain * .8, A(t)); gn.gain.exponentialRampToValueAtTime(0.0001, A(t + 2.3)); n.connect(lp); lp.connect(gn); gn.connect(fx); send(gn, .7);
    }
    function click(t, gain, f) { var n = noiseSrc(t, .02), hp = ctx.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = f || 2400; hp.Q.value = 3; var g = ctx.createGain(); g.gain.setValueAtTime(gain, A(t)); g.gain.exponentialRampToValueAtTime(0.0001, A(t + .03)); n.connect(hp); hp.connect(g); g.connect(fx); }
    function bell(t, f, gain, dur) { var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; var o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.01; var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, A(t)); g.gain.exponentialRampToValueAtTime(gain, A(t + .012)); g.gain.exponentialRampToValueAtTime(0.0001, A(t + dur)); var g2 = ctx.createGain(); g2.gain.value = .25; o.connect(g); o2.connect(g2); g2.connect(g); g.connect(music); o.start(A(t)); o2.start(A(t)); o.stop(A(t + dur + .05)); o2.stop(A(t + dur + .05)); send(g, .9); }
    function pad(t, dur, freqs, gain) {
      freqs.forEach(function (f, i) {
        [0, 1].forEach(function (k) {
          var o = ctx.createOscillator(); o.type = k ? 'sawtooth' : 'triangle'; o.frequency.value = f; o.detune.value = (k ? 7 : -6) + i * 2;
          var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = .5;
          var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, A(t)); g.gain.linearRampToValueAtTime(gain * (k ? .5 : 1), A(t + .7)); g.gain.setValueAtTime(gain * (k ? .5 : 1), A(t + dur - .9)); g.gain.linearRampToValueAtTime(0.0001, A(t + dur + .6));
          o.connect(lp); lp.connect(g); g.connect(music); send(g, .5); o.start(A(t)); o.stop(A(t + dur + .7));
        });
      });
    }
    function whistle(t, tb, gain) { var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(700, A(t)); o.frequency.exponentialRampToValueAtTime(2600, A(tb)); var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, A(t)); g.gain.exponentialRampToValueAtTime(gain, A(t + .15)); g.gain.exponentialRampToValueAtTime(0.0001, A(tb + .03)); o.connect(g); g.connect(fx); o.start(A(t)); o.stop(A(tb + .05)); }
    function burst(tb, pan) {
      var n = noiseSrc(tb, .7), hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900; var g = ctx.createGain(); g.gain.setValueAtTime(.55, A(tb)); g.gain.exponentialRampToValueAtTime(0.0001, A(tb + .6));
      var out = g; try { var p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; } catch (_) {} n.connect(hp); hp.connect(g); out.connect(fx); send(out, .6);
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(110, A(tb)); o.frequency.exponentialRampToValueAtTime(45, A(tb + .35)); var gb = ctx.createGain(); gb.gain.setValueAtTime(.7, A(tb)); gb.gain.exponentialRampToValueAtTime(0.0001, A(tb + .5)); o.connect(gb); gb.connect(fx); o.start(A(tb)); o.stop(A(tb + .55));
      for (var i = 0; i < 16; i++) click(tb + .12 + Math.random() * .9, .05 + Math.random() * .13, 2200 + Math.random() * 3800);
    }

    /* 0 - 6.4  tension: drone, clock ticks, riser */
    [[55, 'sawtooth', 0], [55.5, 'sawtooth', 0], [110, 'triangle', 0]].forEach(function (d) {
      var o = ctx.createOscillator(); o.type = d[1]; o.frequency.value = d[0]; var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(220, A(0)); lp.frequency.exponentialRampToValueAtTime(900, A(S.impact)); lp.frequency.exponentialRampToValueAtTime(2200, A(S.impact + .4));
      var g = ctx.createGain(); g.gain.setValueAtTime(0.0001, A(0)); g.gain.linearRampToValueAtTime(.13, A(4)); g.gain.linearRampToValueAtTime(.2, A(S.impact)); g.gain.setValueAtTime(.2, A(S.end)); g.gain.linearRampToValueAtTime(0.0001, A(DUR));
      o.connect(lp); lp.connect(g); g.connect(music); o.start(A(0)); o.stop(A(DUR + .1)); send(g, .25);
    });
    S.ticks.forEach(function (t, i) { click(t, .22 + i * .03, 1800 + i * 220); });
    whoosh(0.2, 1.8, 180, 900, .18, -.4, .4);                          /* the first soft air as the bars slide in */
    whoosh(S.impact - 3.0, 3.0, 250, 7000, .62, -.9, .9);              /* the riser */
    var ri = ctx.createOscillator(); ri.type = 'sawtooth'; ri.frequency.setValueAtTime(140, A(S.impact - 2.6)); ri.frequency.exponentialRampToValueAtTime(1500, A(S.impact)); var rlp = ctx.createBiquadFilter(); rlp.type = 'lowpass'; rlp.frequency.value = 1800; var rg = ctx.createGain(); rg.gain.setValueAtTime(0.0001, A(S.impact - 2.6)); rg.gain.exponentialRampToValueAtTime(.09, A(S.impact - .05)); rg.gain.exponentialRampToValueAtTime(0.0001, A(S.impact + .08)); ri.connect(rlp); rlp.connect(rg); rg.connect(fx); ri.start(A(S.impact - 2.6)); ri.stop(A(S.impact + .1));
    /* 6.4 impact */
    boom(S.impact, 1.0); whoosh(S.impact - .15, 1.1, 5000, 300, .7, .8, -.8); whoosh(S.impact + .05, 1.6, 1200, 160, .35, -.7, .7);
    /* chords after the hit */
    var CH = [[220, 261.63, 329.63], [174.61, 220, 261.63], [196, 246.94, 293.66], [164.81, 220, 246.94]];
    for (var c = 0; c < 4; c++) pad(S.impact + c * 2.5, 2.5, CH[c], .075);
    /* sparkle arpeggio */
    var PEN = [880, 1046.5, 1318.5, 1568, 1760, 2093]; var at = S.impact + 1.5, k = 0;
    while (at < S.end + .6) { bell(at, PEN[(k * 7 + (k >> 2)) % PEN.length], .05 + (k % 3) * .008, 1.1); at += .27; k++; }
    /* fireworks locked to the visual bursts */
    S.bursts.forEach(function (b) { whistle(b[0] - .72, b[0], .035); burst(b[0], (b[1] - .5) * 1.6); });
    /* the last shimmer */
    [1318.5, 1760, 2093, 2637].forEach(function (f, i) { bell(S.end - .1 + i * .09, f, .045, 2.6); });

    return { master: master, music: music, analyser: an, comp: comp,
      /* make room for the voice: the music drops to half, the fireworks to two thirds, then both swell back */
      duck: function (t, dur) { [[music.gain, .45], [fx.gain, .66]].forEach(function (x) { var g = x[0]; g.setValueAtTime(1, A(t - .15)); g.linearRampToValueAtTime(x[1], A(t + .1)); g.setValueAtTime(x[1], A(t + dur)); g.linearRampToValueAtTime(1, A(t + dur + .7)); }); } };
  }

  /* ---------- the voice: the phone's own text-to-speech ---------- */
  function pickVoice() {
    var ss = W.speechSynthesis; if (!ss) return null; var vs = []; try { vs = ss.getVoices() || []; } catch (_) {} if (!vs.length) return null;
    var best = null, bs = -99;
    vs.forEach(function (v) {
      var s = 0, n = (v.name || '') + ' ' + (v.voiceURI || ''), l = (v.lang || '').replace('_', '-').toLowerCase();
      if (l.indexOf('en') !== 0) return;
      if (/en-ng/.test(l)) s += 4; else if (/en-gb/.test(l)) s += 3; else if (/en-us/.test(l)) s += 2; else s += 1;
      if (/premium|enhanced|siri|neural|natural/i.test(n)) s += 6;
      if (/\b(daniel|aaron|arthur|oliver|reed|rishi|evan|nathan|google uk english male|male)\b/i.test(n)) s += 3;
      if (/\b(samantha|ava|serena|allison|susan|nicky|karen)\b/i.test(n)) s += 1;
      if (/compact|novelty|whisper|bells|bad news|good news|zarvox|trinoids|cellos|organ|boing|bubbles|jester|superstar|wobble|albert|fred|junior|kathy|ralph|princess|hysterical/i.test(n)) s -= 8;
      if (v.localService) s += 1;
      if (s > bs) { bs = s; best = v; }
    });
    return best;
  }
  function say(text) {
    var ss = W.speechSynthesis; if (!ss || !film || film.muted) return false;
    try {
      var u = new W.SpeechSynthesisUtterance(text), v = pickVoice(); u.lang = 'en-GB'; if (v) { try { u.voice = v; u.lang = v.lang || 'en-GB'; } catch (_) {} }
      u.rate = .86; u.pitch = .8; u.volume = 1; ss.speak(u); film.spoken.push(text); return true;
    } catch (_) { return false; }
  }

  /* ================== VISUALS ================== */
  var CSS = '#bmnNY{position:fixed;inset:0;z-index:2147483400;display:none;overflow:hidden;color:#fff;background:#05040b;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",system-ui,sans-serif;-webkit-tap-highlight-color:transparent;touch-action:manipulation;-webkit-user-select:none;user-select:none}'
    + '#bmnNY.on{display:block}'
    + '#bmnNY .ny-bg{position:absolute;inset:0;background:radial-gradient(120% 80% at 50% 110%,#3a1c71 0%,#1b1040 38%,#07060f 75%);opacity:0;transition:opacity 1.4s ease}'
    + '#bmnNY.on .ny-bg{opacity:1}#bmnNY.ph-film .ny-bg{opacity:.0}#bmnNY.ph-film.lit .ny-bg{opacity:1;transition:opacity .35s ease}'
    + '#bmnNY .ny-bg::after{content:"";position:absolute;inset:-20%;background:radial-gradient(40% 30% at 20% 20%,rgba(255,190,120,.16),transparent 70%),radial-gradient(35% 28% at 85% 30%,rgba(120,160,255,.16),transparent 70%);animation:nyDrift 14s ease-in-out infinite alternate}'
    + '@keyframes nyDrift{to{transform:translate3d(4%,3%,0) scale(1.08)}}'
    + '#bmnNY canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}'
    + '#bmnNY .ny-stage{position:absolute;inset:0}'
    + '#bmnNY.ph-film .ny-stage{animation:nyPush 15s linear forwards}@keyframes nyPush{from{transform:scale(1)}to{transform:scale(1.07)}}'
    /* poster */
    + '#bmnNY .ny-poster{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:24px}'
    + '#bmnNY.ph-poster .ny-poster{display:flex}'
    + '#bmnNY .ny-pk{font-size:12.5px;letter-spacing:.42em;text-transform:uppercase;color:rgba(255,255,255,.65)}'
    + '#bmnNY .ny-pt{font-size:min(15vw,64px);font-weight:800;letter-spacing:-.03em;line-height:1;background:linear-gradient(100deg,#fff2c2,#ffcf6b 40%,#ff9a62 70%,#ffe9a8);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}'
    + '#bmnNY .ny-play{position:relative;width:96px;height:96px;margin-top:10px;border:0;border-radius:50%;color:#fff;font-size:34px;padding:0 0 0 6px;background:rgba(255,255,255,.1);-webkit-backdrop-filter:blur(18px) saturate(1.6);backdrop-filter:blur(18px) saturate(1.6);box-shadow:inset 0 0 0 .6px rgba(255,255,255,.4),inset .8px 1px 0 -.4px rgba(255,255,255,.8),0 18px 50px rgba(0,0,0,.5);cursor:pointer;transition:transform .35s cubic-bezier(.34,1.56,.64,1)}'
    + '#bmnNY .ny-play:active{transform:scale(.92)}'
    + '#bmnNY .ny-play::before{content:"";position:absolute;inset:-10px;border-radius:50%;border:1.5px solid rgba(255,214,140,.55);animation:nyRing 2.2s ease-out infinite}@keyframes nyRing{from{transform:scale(.86);opacity:.9}to{transform:scale(1.5);opacity:0}}'
    + '#bmnNY .ny-ps{font-size:13px;color:rgba(255,255,255,.62)}'
    + '#bmnNY .ny-mute{display:block;margin-top:2px;border:0;background:none;color:rgba(255,255,255,.7);font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:4px;cursor:pointer;padding:8px 14px}'
    /* film */
    + '#bmnNY .ny-cine{position:absolute;inset:0;display:none}#bmnNY.ph-film .ny-cine{display:block}'
    + '#bmnNY .ny-cap{position:absolute;left:0;right:0;top:40%;text-align:center;font-size:min(8.2vw,34px);font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#fff;padding:0 18px;opacity:0;filter:blur(14px);transform:scale(1.14);transition:opacity .7s ease,filter .7s ease,transform 1.6s cubic-bezier(.2,.8,.2,1),letter-spacing 1.6s cubic-bezier(.2,.8,.2,1);text-shadow:0 0 30px rgba(255,200,120,.35)}'
    + '#bmnNY .ny-cap.in{opacity:1;filter:blur(0);transform:scale(1);letter-spacing:.3em}'
    + '#bmnNY .ny-cap.out{opacity:0;filter:blur(10px);transform:scale(.96);transition:opacity .45s ease,filter .45s ease,transform .45s ease}'
    + '#bmnNY .ny-pre{position:absolute;left:0;right:0;top:34%;text-align:center;font-size:13px;letter-spacing:.5em;text-transform:uppercase;color:rgba(255,255,255,.72);opacity:0;transition:opacity .8s ease}#bmnNY .ny-pre.in{opacity:1}'
    + '#bmnNY .ny-big{position:absolute;left:0;right:0;top:50%;margin-top:calc(min(26vw,128px) * -.62);text-align:center;font-size:min(34vw,170px);line-height:1;font-weight:800;letter-spacing:-.04em;background:linear-gradient(100deg,#fff2c2 0%,#ffcf6b 22%,#ff9a62 45%,#ffe9a8 62%,#ffcf6b 80%,#fff2c2 100%);background-size:240% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 8px 40px rgba(255,170,80,.5));opacity:0;transform:scale(.05)}'
    + '#bmnNY.hit .ny-big{animation:nyFly 1.5s cubic-bezier(.12,.9,.2,1) forwards,nyShine 5.5s 1.6s ease-in-out infinite}'
    + '@keyframes nyFly{0%{opacity:0;transform:scale(.04);filter:blur(30px) drop-shadow(0 8px 40px rgba(255,170,80,.5))}12%{opacity:1}70%{transform:scale(1.07);filter:blur(0) drop-shadow(0 8px 40px rgba(255,170,80,.5))}100%{opacity:1;transform:scale(1);filter:blur(0) drop-shadow(0 8px 40px rgba(255,170,80,.5))}}@keyframes nyShine{0%,100%{background-position:100% 0}50%{background-position:0 0}}'
    + '#bmnNY .ny-hny{position:absolute;left:0;right:0;top:calc(50% + min(18vw,90px));text-align:center;font-size:min(6.6vw,28px);font-weight:600;letter-spacing:.9em;text-transform:uppercase;color:#fff;opacity:0;padding-left:.9em;filter:blur(6px);text-shadow:0 0 26px rgba(255,200,120,.45)}'
    + '#bmnNY .ny-hny.in{animation:nyTrack 2.2s cubic-bezier(.2,.8,.2,1) forwards}@keyframes nyTrack{from{opacity:0;letter-spacing:.9em;filter:blur(6px)}to{opacity:1;letter-spacing:.34em;filter:blur(0)}}'
    + '#bmnNY .ny-flash{position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,#fff 0%,#ffe9b8 30%,rgba(255,200,120,0) 70%);opacity:0;pointer-events:none}'
    + '#bmnNY.hit .ny-flash{animation:nyFlash 1.1s ease-out forwards}@keyframes nyFlash{0%{opacity:1}100%{opacity:0}}'
    + '#bmnNY .ny-ring{position:absolute;left:50%;top:50%;width:40vmin;height:40vmin;margin:-20vmin 0 0 -20vmin;border-radius:50%;border:2px solid rgba(255,225,170,.9);box-shadow:0 0 60px rgba(255,190,110,.6),inset 0 0 40px rgba(255,190,110,.35);opacity:0;transform:scale(.1)}'
    + '#bmnNY.hit .ny-ring{animation:nyRingOut 1.5s cubic-bezier(.1,.7,.2,1) forwards}@keyframes nyRingOut{0%{opacity:1;transform:scale(.1)}100%{opacity:0;transform:scale(4.2)}}'
    + '#bmnNY .ny-streak{position:absolute;left:-10%;right:-10%;top:50%;height:3px;margin-top:-1.5px;background:linear-gradient(90deg,transparent,rgba(255,220,160,.0) 10%,rgba(255,235,200,.95) 50%,rgba(255,220,160,0) 90%,transparent);box-shadow:0 0 30px 6px rgba(255,190,110,.45);opacity:0;transform:scaleX(.05)}'
    + '#bmnNY.hit .ny-streak{animation:nyStreak 1.6s cubic-bezier(.1,.8,.2,1) forwards}@keyframes nyStreak{0%{opacity:1;transform:scaleX(.05)}30%{opacity:1;transform:scaleX(1)}100%{opacity:0;transform:scaleX(1.25)}}'
    + '#bmnNY.shake .ny-stage{animation:nyShake .55s ease-out,nyPush 15s linear forwards}@keyframes nyShake{0%{transform:translate(0,0) scale(1.03)}15%{transform:translate(-7px,5px) scale(1.04)}30%{transform:translate(6px,-5px)}45%{transform:translate(-4px,3px)}60%{transform:translate(3px,-2px)}100%{transform:translate(0,0)}}'
    + '#bmnNY .ny-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 50%,transparent 45%,rgba(0,0,0,.65) 100%)}'
    + '#bmnNY .ny-vig.pulse{animation:nyPulse .3s ease-out}@keyframes nyPulse{0%{box-shadow:inset 0 0 0 100vmax rgba(255,255,255,.07)}100%{box-shadow:inset 0 0 0 100vmax rgba(255,255,255,0)}}'
    + '#bmnNY .ny-grain{position:absolute;inset:-50%;pointer-events:none;opacity:.09;mix-blend-mode:overlay;background-size:128px 128px;animation:nyGrain .9s steps(6) infinite}@keyframes nyGrain{0%{transform:translate(0,0)}20%{transform:translate(-6%,4%)}40%{transform:translate(5%,-7%)}60%{transform:translate(-3%,8%)}80%{transform:translate(7%,2%)}100%{transform:translate(0,0)}}'
    + '#bmnNY .ny-bar{position:absolute;left:0;right:0;height:11vh;background:#000;z-index:3;transition:transform 1.3s cubic-bezier(.2,.8,.2,1);display:none}'
    + '#bmnNY.ph-film .ny-bar{display:block}#bmnNY .ny-bar.t{top:0;transform:translateY(-101%)}#bmnNY .ny-bar.b{bottom:0;transform:translateY(101%);display:none;align-items:center;justify-content:center}'
    + '#bmnNY.ph-film .ny-bar.b{display:flex}#bmnNY.ph-film.bars .ny-bar{transform:none}'
    + '#bmnNY .ny-sub2{font-size:14px;letter-spacing:.04em;color:rgba(255,255,255,.88);text-align:center;padding:0 18px;opacity:0;transition:opacity .4s ease}#bmnNY .ny-sub2.in{opacity:1}'
    /* controls */
    + '#bmnNY .ny-x,#bmnNY .ny-skip,#bmnNY .ny-snd{position:absolute;top:calc(env(safe-area-inset-top,0px) + 12px);height:38px;border:0;border-radius:19px;color:#fff;font:inherit;font-size:14px;font-weight:600;background:rgba(255,255,255,.12);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.3);cursor:pointer;z-index:6}'
    + '#bmnNY .ny-x{right:14px;width:38px;font-size:20px}#bmnNY .ny-skip{left:14px;padding:0 16px;display:none}#bmnNY .ny-snd{left:84px;width:38px;display:none}'
    + '#bmnNY.ph-film .ny-skip,#bmnNY.ph-film .ny-snd{display:block}#bmnNY.ph-film .ny-x{display:none}'
    + '#bmnNY.ph-film .ny-skip,#bmnNY.ph-film .ny-snd{top:calc(env(safe-area-inset-top,0px) + 12vh + 8px)}'
    /* end card */
    + '#bmnNY .ny-wrap{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top,0px) + 24px) 22px calc(env(safe-area-inset-bottom,0px) + 28px);text-align:center;gap:14px}'
    + '#bmnNY.ph-end .ny-wrap{display:flex}'
    + '#bmnNY .ny-kick{font-size:13px;letter-spacing:.34em;text-transform:uppercase;color:rgba(255,255,255,.72);opacity:0;transform:translateY(10px);animation:nyUp .9s .15s cubic-bezier(.2,.8,.2,1) forwards}'
    + '#bmnNY .ny-year{font-size:min(30vw,148px);line-height:.95;font-weight:800;letter-spacing:-.04em;margin:2px 0 0;background:linear-gradient(100deg,#fff2c2 0%,#ffcf6b 22%,#ff9a62 45%,#ffe9a8 62%,#ffcf6b 80%,#fff2c2 100%);background-size:240% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;filter:drop-shadow(0 6px 34px rgba(255,170,80,.38));opacity:0;transform:scale(.9) translateY(12px);animation:nyPop .9s .2s cubic-bezier(.2,1.2,.3,1) forwards,nyShine 5.5s 1.6s ease-in-out infinite}'
    + '@keyframes nyPop{to{opacity:1;transform:none}}@keyframes nyUp{to{opacity:1;transform:none}}'
    + '#bmnNY .ny-card{width:min(92vw,380px);margin-top:10px;padding:18px 18px 16px;border-radius:30px;background:rgba(255,255,255,.08);-webkit-backdrop-filter:blur(22px) saturate(1.7);backdrop-filter:blur(22px) saturate(1.7);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.28),inset .8px 1px 0 -.4px rgba(255,255,255,.7),inset -.8px -1px 0 -.4px rgba(255,255,255,.35),0 24px 60px rgba(0,0,0,.45);opacity:0;transform:translateY(18px) scale(.97);animation:nyPop .8s .45s cubic-bezier(.2,.9,.25,1) forwards}'
    + '#bmnNY .ny-msg{font-size:17px;line-height:1.35;font-weight:600;margin:0 0 4px}#bmnNY .ny-sub{font-size:13.5px;line-height:1.4;color:rgba(255,255,255,.7);margin:0}'
    + '#bmnNY .ny-cd{display:flex;justify-content:center;gap:10px;margin:2px 0 12px}#bmnNY .ny-cd div{min-width:64px;padding:10px 6px 8px;border-radius:18px;background:rgba(255,255,255,.07);box-shadow:inset 0 0 0 .5px rgba(255,255,255,.22)}'
    + '#bmnNY .ny-cd b{display:block;font-size:28px;font-variant-numeric:tabular-nums;font-weight:700}#bmnNY .ny-cd small{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:rgba(255,255,255,.6)}'
    + '#bmnNY .ny-go{margin-top:14px;width:100%;border:0;border-radius:999px;padding:14px 18px;font:inherit;font-size:16px;font-weight:700;color:#2a1405;background:linear-gradient(180deg,#ffe3a1,#ffb454);box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 10px 28px rgba(255,160,60,.38);cursor:pointer;transition:transform .35s cubic-bezier(.34,1.56,.64,1)}#bmnNY .ny-go:active{transform:scale(.95)}'
    + '#bmnNY .ny-replay{margin-top:8px;border:0;background:none;color:rgba(255,255,255,.7);font:inherit;font-size:14px;text-decoration:underline;text-underline-offset:4px;cursor:pointer;padding:8px}'
    + 'html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-card,html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-x,html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-skip,html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-snd,html:not([data-bmn-glass-tier="ios"]) #bmnNY .ny-play{-webkit-backdrop-filter:none;backdrop-filter:none;background:rgba(30,22,60,.78)}'
    + '@media (prefers-reduced-motion:reduce){#bmnNY .ny-replay{display:none}#bmnNY .ny-bg::after,#bmnNY .ny-year,#bmnNY .ny-grain{animation:none!important}#bmnNY .ny-kick,#bmnNY .ny-year,#bmnNY .ny-card{opacity:1!important;transform:none!important;animation:none!important}}';

  function grainUrl() {
    try { var c = D.createElement('canvas'); c.width = c.height = 128; var x = c.getContext('2d'), im = x.createImageData(128, 128); for (var i = 0; i < im.data.length; i += 4) { var v = (Math.random() * 255) | 0; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } x.putImageData(im, 0, 0); return c.toDataURL('image/png'); } catch (_) { return ''; }
  }

  /* The app's low-power mode (body.low-power, on by default for Android) force-disables every animation and transition with
   * !important rules. The film is a one-off that the person starts with a tap, so its own motion is re-declared for
   * body.low-power with a higher specificity (an #id in the selector) and !important: same values, it just wins. */
  function immune(styleEl) {
    try {
      var sh = styleEl.sheet, rules = sh.cssRules, out = [], i, j, k;
      for (i = 0; i < rules.length; i++) {
        var r = rules[i]; if (r.type !== 1 || !/^#bmnNY/.test(r.selectorText)) continue;
        var props = []; for (j = 0; j < r.style.length; j++) { var n = r.style[j]; if (/^(animation|transition)/.test(n)) props.push(n); }
        if (!props.length) continue;
        var sel = r.selectorText.split(',').map(function (x) { return 'html body.low-power ' + x.trim(); }).join(',');
        var decl = props.map(function (n) { return n + ':' + r.style.getPropertyValue(n) + '!important'; }).join(';');
        out.push(sel + '{' + decl + '}');
      }
      if (out.length) { var t = D.createElement('style'); t.id = 'bmnNYCssLP'; t.textContent = out.join('\n'); D.head.appendChild(t); }
    } catch (_) {}
  }

  function build() {
    if (V) return;
    var s = D.createElement('style'); s.id = 'bmnNYCss'; s.textContent = CSS; D.head.appendChild(s);
    immune(s);
    V = D.createElement('div'); V.id = 'bmnNY'; V.setAttribute('role', 'dialog'); V.setAttribute('aria-label', 'New Year film');
    V.innerHTML = '<div class="ny-bg"></div>'
      + '<div class="ny-stage"><canvas aria-hidden="true"></canvas>'
      + '<div class="ny-cine"><div class="ny-pre" id="nyPre"></div><div class="ny-cap" id="nyCap"></div><div class="ny-big" id="nyBig"></div><div class="ny-hny" id="nyHny">Happy New Year</div><div class="ny-streak"></div><div class="ny-ring"></div></div></div>'
      + '<div class="ny-flash"></div><div class="ny-vig" id="nyVig"></div><div class="ny-grain" id="nyGrain"></div>'
      + '<div class="ny-bar t"></div><div class="ny-bar b"><div class="ny-sub2" id="nySub2"></div></div>'
      + '<div class="ny-poster"><div class="ny-pk">BMN presents</div><div class="ny-pt" id="nyPt"></div><button type="button" class="ny-play" data-ny="play" aria-label="Play with sound">\u25b6</button><div class="ny-ps">Tap to play with sound</div><button type="button" class="ny-mute" data-ny="silent">Play without sound</button></div>'
      + '<button type="button" class="ny-skip" data-ny="skip">Skip</button><button type="button" class="ny-snd" data-ny="snd" aria-label="Sound on or off">\ud83d\udd0a</button><button type="button" class="ny-x" data-ny="close" aria-label="Close">\u00d7</button>'
      + '<div class="ny-wrap"><div class="ny-kick" id="nyKick"></div><div class="ny-year" id="nyYear"></div>'
      + '<div class="ny-card"><div id="nyCd" class="ny-cd"></div><p class="ny-msg" id="nyMsg"></p><p class="ny-sub" id="nySub"></p><button type="button" class="ny-go" data-ny="close" id="nyGo"></button><button type="button" class="ny-replay" data-ny="replay">Watch again</button></div></div>';
    (D.getElementById('lgtt') || D.body).appendChild(V);   /* inside #lgtt: in Community the site hides other body-level elements */
    cv = V.querySelector('canvas');
    var gu = grainUrl(); if (gu) D.getElementById('nyGrain').style.backgroundImage = 'url(' + gu + ')';
    V.addEventListener('click', function (e) {
      var t = e.target, b = t.closest && t.closest('[data-ny]'), a = b && b.getAttribute('data-ny');
      if (a === 'close') close(); else if (a === 'play') play(true); else if (a === 'silent') play(false); else if (a === 'skip') toEnd(); else if (a === 'snd') toggleSound(); else if (a === 'replay') { toPoster(); }
      else if (V.classList.contains('ph-end') && (t === cv || t.classList.contains('ny-wrap'))) burstAt(e.clientX, e.clientY, 1.15);
    });
  }

  /* ---------- fireworks canvas ---------- */
  var PAL = [[255, 214, 120], [255, 160, 90], [255, 120, 160], [150, 190, 255], [190, 150, 255], [120, 235, 220], [255, 255, 255]];
  function size() {
    var dpr = Math.min(W.devicePixelRatio || 1, ios() ? 2 : 1.5);
    cv.width = Math.round(V.clientWidth * dpr); cv.height = Math.round(V.clientHeight * dpr); cx = cv.getContext('2d'); cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function burstAt(x, y, k) {
    var base = PAL[(Math.random() * PAL.length) | 0], alt = PAL[(Math.random() * PAL.length) | 0], n = Math.round((ios() ? 84 : 46) * (k || 1)), ring = Math.random() < .35;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2 + Math.random() * .08, sp = ring ? 3.1 + Math.random() * .25 : 1.2 + Math.random() * 3.6, c = (i % 3 === 0) ? alt : base;
      parts.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, dec: .008 + Math.random() * .010, c: c, r: 1.1 + Math.random() * 1.5 });
    }
    if (parts.length > 900) parts.splice(0, parts.length - 900);
    try { if (W.navigator.vibrate && !ios()) W.navigator.vibrate(8); } catch (_) {}
  }
  /* a rocket flies from the bottom to (tx,ty) in `dur` seconds, then bursts: used for scripted (film) and random (end card) launches */
  function launchTo(tx, ty, dur) { rockets.push({ x0: V.clientWidth * (.3 + Math.random() * .4), y0: V.clientHeight + 6, tx: tx, ty: ty, t0: performance.now(), dur: (dur || .75) * 1000, tr: [] }); }
  function frame(t) {
    raf = W.requestAnimationFrame(frame);
    if (D.hidden) return;
    var dt = Math.min(2, (t - (last || t)) / 16.7 || 1); last = t;
    var w = V.clientWidth, h = V.clientHeight;
    cx.globalCompositeOperation = 'destination-out'; cx.fillStyle = 'rgba(0,0,0,' + (0.2 * dt).toFixed(3) + ')'; cx.fillRect(0, 0, w, h);
    cx.globalCompositeOperation = 'lighter';
    var cls = V.classList;
    if (cls.contains('ph-film') && film) {                                   /* floating light motes: depth in the dark opening */
      while (motes.length < (ios() ? 46 : 24)) motes.push({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 3.2, vy: -.12 - Math.random() * .3, vx: (Math.random() - .5) * .15, a: .08 + Math.random() * .2, p: Math.random() * 6 });
      for (var m = 0; m < motes.length; m++) { var o = motes[m]; o.x += o.vx * dt; o.y += o.vy * dt; o.p += .02 * dt; if (o.y < -10) { o.y = h + 10; o.x = Math.random() * w; } cx.fillStyle = 'rgba(255,214,150,' + (o.a * (.6 + .4 * Math.sin(o.p))).toFixed(3) + ')'; cx.beginPath(); cx.arc(o.x, o.y, o.r, 0, 6.2832); cx.fill(); }
    }
    if (cls.contains('ph-end') && t > nextLaunch && rockets.length < 3) { launchTo(w * (.12 + Math.random() * .76), h * (.1 + Math.random() * .38), .75); nextLaunch = t + (state && state.rush ? 280 : 750) + Math.random() * 900; }
    var now = performance.now();
    for (var i = rockets.length - 1; i >= 0; i--) {
      var r = rockets[i], k = Math.min(1, (now - r.t0) / r.dur), e = 1 - Math.pow(1 - k, 2.2), x = r.x0 + (r.tx - r.x0) * e, y = r.y0 + (r.ty - r.y0) * e;
      r.tr.push(x, y); if (r.tr.length > 16) r.tr.splice(0, 2);
      cx.strokeStyle = 'rgba(255,225,170,.8)'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(r.tr[0], r.tr[1]); for (var j = 2; j < r.tr.length; j += 2) cx.lineTo(r.tr[j], r.tr[j + 1]); cx.stroke();
      if (k >= 1) { burstAt(r.tx, r.ty, 1.1); rockets.splice(i, 1); }
    }
    for (var q = parts.length - 1; q >= 0; q--) {
      var p = parts[q]; p.vx *= .985; p.vy = p.vy * .985 + .035 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= p.dec * dt;
      if (p.life <= 0) { parts.splice(q, 1); continue; }
      var a = Math.max(0, p.life), rad = p.r * (.6 + a * .6);
      cx.fillStyle = 'rgba(' + p.c[0] + ',' + p.c[1] + ',' + p.c[2] + ',' + (a * .95).toFixed(3) + ')'; cx.beginPath(); cx.arc(p.x, p.y, rad, 0, 6.2832); cx.fill();
    }
    if (film) runTimeline();
  }

  /* ---------- the film timeline (visuals), in lock-step with the pre-scheduled audio ---------- */
  function cap(text, hold) {
    var el = D.getElementById('nyCap'); el.className = 'ny-cap'; el.textContent = text; void el.offsetWidth; el.classList.add('in');
    if (hold) setTimeout(function () { el.classList.remove('in'); el.classList.add('out'); }, hold);
  }
  function sub2(text) { var s = D.getElementById('nySub2'); s.textContent = text; s.classList.add('in'); clearTimeout(sub2._t); sub2._t = setTimeout(function () { s.classList.remove('in'); }, 2600); }
  function events(S, y) {
    var ev = [
      { t: .05, fn: function () { V.classList.add('bars'); } },
      { t: 3.9, fn: function () { V.classList.add('lit'); } },
      { t: S.impact - .02, fn: function () { V.classList.add('hit', 'shake'); D.getElementById('nyBig').textContent = String(y); D.getElementById('nyPre').textContent = isBefore() ? 'Get ready for' : 'Welcome to'; D.getElementById('nyPre').classList.add('in'); } },
      { t: S.impact + .6, fn: function () { V.classList.remove('shake'); V.classList.add('shake0'); } },
      { t: S.impact + 1.8, fn: function () { for (var i = 0; i < 3; i++) burstAt(V.clientWidth * (.2 + i * .3), V.clientHeight * .22, .7); } },
      { t: 10.9, fn: function () { D.getElementById('nyHny').classList.add('in'); } },
      { t: S.end, fn: function () { toEnd(true); } }
    ];
    S.vo.forEach(function (v, i) { ev.push({ t: v.t, fn: function () { if (i < 2) cap(v.cap.toUpperCase(), 1500); sub2(v.cap); say(v.say); } }); });
    S.ticks.forEach(function (t) { ev.push({ t: t, fn: function () { var g = D.getElementById('nyVig'); g.classList.remove('pulse'); void g.offsetWidth; g.classList.add('pulse'); } }); });
    S.bursts.forEach(function (b) {
      ev.push({ t: b[0] - .72, fn: function () { launchTo(V.clientWidth * b[1], V.clientHeight * b[2], .72); } });
    });
    ev.sort(function (a, b) { return a.t - b.t; }); return ev;
  }
  function runTimeline() {
    var f = film, t = (performance.now() - f.t0) / 1000;
    while (film === f && f.i < f.ev.length && f.ev[f.i].t <= t) { var e = f.ev[f.i++]; try { e.fn(); } catch (_) {} }
  }

  /* ---------- phases ---------- */
  function setPhase(p) { ['ph-poster', 'ph-film', 'ph-end'].forEach(function (c) { V.classList.toggle(c, c === 'ph-' + p); }); V.setAttribute('data-phase', p); }
  function endFilm() {
    if (!film) return; var f = film; film = null;
    try { if (W.speechSynthesis) W.speechSynthesis.cancel(); } catch (_) {}
    try { if (f.ctx) { var c = f.ctx; try { f.score.master.gain.cancelScheduledValues(0); f.score.master.gain.setTargetAtTime(0, c.currentTime, .12); } catch (_) {} setTimeout(function () { try { c.close(); } catch (_) {} }, 600); } } catch (_) {}
    V.classList.remove('hit', 'shake', 'shake0', 'lit', 'bars');
    ['nyCap', 'nyPre', 'nyHny', 'nySub2'].forEach(function (id) { var e = D.getElementById(id); if (e) { e.className = e.className.replace(/\b(in|out)\b/g, '').trim(); } });
    motes = [];
  }
  function toPoster() { endFilm(); parts = []; rockets = []; setPhase('poster'); }
  function toEnd(natural) {
    endFilm(); setPhase('end'); paint(); nextLaunch = 0; state = state || {}; state.rush = !!natural;
    if (natural) { for (var i = 0; i < 4; i++) burstAt(V.clientWidth * (.2 + i * .2), V.clientHeight * (.18 + (i % 2) * .12), 1.1); setTimeout(function () { if (state) state.rush = false; }, 6000); }
  }
  function toggleSound() {
    if (!film) return; film.muted = !film.muted; var b = V.querySelector('.ny-snd'); b.textContent = film.muted ? '\ud83d\udd07' : '\ud83d\udd0a';
    try { film.score && film.score.master.gain.setTargetAtTime(film.muted ? 0 : .82, film.ctx.currentTime, .05); } catch (_) {}
    if (film.muted) { try { W.speechSynthesis && W.speechSynthesis.cancel(); } catch (_) {} }
  }
  function play(withSound) {
    if (film || calm()) { if (calm()) toEnd(); return; }
    var y = yearNow(), S = script(y), ctx = null, sc = null;
    /* both unlocks happen inside this tap: iPhone only allows sound and speech that start from a tap */
    if (withSound) {
      try { var AC = W.AudioContext || W.webkitAudioContext; if (AC) { ctx = new AC(); if (ctx.state === 'suspended') ctx.resume(); sc = score(ctx, ctx.currentTime + .12, S); S.vo.forEach(function (v) { sc.duck(.12 + v.t, 2.4); }); } } catch (_) { ctx = null; sc = null; }
      try { var ss = W.speechSynthesis; if (ss) { ss.cancel(); var u = new W.SpeechSynthesisUtterance(' '); u.volume = 0; ss.speak(u); ss.getVoices(); } } catch (_) {}
    }
    setPhase('film'); parts = []; rockets = []; motes = [];
    film = { t0: performance.now() + 120, ev: events(S, y), i: 0, ctx: ctx, score: sc, muted: !withSound, spoken: [], S: S };
    if (!withSound) V.querySelector('.ny-snd').textContent = '\ud83d\udd07'; else V.querySelector('.ny-snd').textContent = '\ud83d\udd0a';
    D.getElementById('nyBig').textContent = String(y);
    W.BMNNewYear._film = film;
  }

  /* ---------- end card text ---------- */
  function paint() {
    var d = nowD(), inf = info(d), yr = yearNow(), before = isBefore();
    if (state && state.before && !before && V.classList.contains('ph-end')) { state.rush = true; for (var i = 0; i < 6; i++) burstAt(V.clientWidth * (.15 + Math.random() * .7), V.clientHeight * (.12 + Math.random() * .35), 1.25); setTimeout(function () { if (state) state.rush = false; }, 9000); }
    state = state || { rush: false }; state.before = before;
    D.getElementById('nyYear').textContent = String(yr); D.getElementById('nyPt').textContent = String(yr);
    D.getElementById('nyKick').textContent = before ? 'The countdown to' : 'Happy New Year';
    var cd = D.getElementById('nyCd'), msg = D.getElementById('nyMsg'), sub = D.getElementById('nySub'), go = D.getElementById('nyGo');
    if (before && inf) {
      var ms = Math.max(0, inf.target - d), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
      cd.style.display = ''; cd.innerHTML = '<div><b>' + p2(h) + '</b><small>hours</small></div><div><b>' + p2(m) + '</b><small>min</small></div><div><b>' + p2(s) + '</b><small>sec</small></div>';
      msg.textContent = 'Almost ' + yr + '.'; sub.textContent = 'Thank you for building this community with us. Stay on, the fireworks are on us at midnight.'; go.textContent = 'Continue to BMN';
    } else {
      cd.style.display = 'none'; cd.innerHTML = '';
      msg.textContent = 'Welcome to ' + yr + '.'; sub.textContent = 'New stories, new friends, new moments. Thank you for being part of BMN. Make it yours.'; go.textContent = 'Let\u2019s go';
    }
  }

  function open(opts) {
    openOpts = opts || {}; build();
    if (V.classList.contains('on')) return;
    V.classList.add('on'); state = null; paint();
    var skipFilm = openOpts.film === false || calm();
    setPhase(skipFilm ? 'end' : 'poster');
    size(); parts = []; rockets = []; last = 0; nextLaunch = 0; W.addEventListener('resize', size);
    raf = W.requestAnimationFrame(frame);
    if (skipFilm && !calm()) setTimeout(function () { if (V.classList.contains('on')) burstAt(V.clientWidth * .5, V.clientHeight * .3, 1.4); }, 500);
    tmr = setInterval(paint, 1000);
    try { var inf = info(nowD()); ls(KEY + (inf ? inf.year : 'x'), '1'); } catch (_) {}
  }
  function close() {
    if (!V || !V.classList.contains('on')) return false;
    endFilm(); V.classList.remove('on', 'ph-poster', 'ph-film', 'ph-end'); W.cancelAnimationFrame(raf); raf = 0; clearInterval(tmr); tmr = 0; W.removeEventListener('resize', size); parts = []; rockets = []; state = null;
    try { cx && cx.clearRect(0, 0, cv.width, cv.height); } catch (_) {}
    return true;
  }

  function auto() {
    var inf = info(new Date()); if (!inf || ls(KEY + inf.year) === '1') return;
    if (!D.getElementById('lgtt') || D.hidden) { setTimeout(auto, 4000); return; }
    var st = D.getElementById('bmsView'); if (st && st.getBoundingClientRect().width > 40) { setTimeout(auto, 6000); return; }
    open();
  }
  W.__bmnNewYearStepBack = function () { return close(); };

  /* offline render of the sound bed (no voice) for previews/tests: returns Int16 PCM mono mixdown at 22.05 kHz as base64 */
  function renderBed(year) {
    var OAC = W.OfflineAudioContext || W.webkitOfflineAudioContext, sr = 22050, ctx = new OAC(2, sr * DUR, sr), S = script(year || 2027);
    var sc = score(ctx, 0, S); S.vo.forEach(function (v) { sc.duck(v.t, 2.4); }); return ctx.startRendering().then(function (buf) {
      var L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length, out = new Int16Array(n * 2);
      for (var i = 0; i < n; i++) { out[i * 2] = Math.max(-1, Math.min(1, L[i])) * 32767; out[i * 2 + 1] = Math.max(-1, Math.min(1, R[i])) * 32767; }
      var b = new Uint8Array(out.buffer), s = '', CH = 0x8000; for (var k = 0; k < b.length; k += CH) s += String.fromCharCode.apply(null, b.subarray(k, k + CH)); return { sr: sr, b64: W.btoa(s) };
    });
  }
  W.BMNNewYear = { open: open, close: close, info: info, play: play, _auto: auto, _render: renderBed, _script: script, _meter: function () { var f = film; if (!f || !f.score || !f.score.analyser) return -1; var a = new Float32Array(f.score.analyser.fftSize); f.score.analyser.getFloatTimeDomainData(a); var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / a.length); }, _state: function () { return film ? { t: (performance.now() - film.t0) / 1000, spoken: film.spoken.slice(), muted: film.muted, ctx: film.ctx && film.ctx.state } : null; } };
  setTimeout(auto, 3800);
})();
