// TEST ONLY. Describes an iPhone home-screen (standalone) web app for Chromium: full-screen viewport, display-mode
// standalone, navigator.standalone, and the real safe-area insets via CDP. Not iOS Safari; see tests/front/README.md.
const IPHONE = { w: 390, h: 844, top: 47, bottom: 34 }; // iPhone 14 portrait
const ctxOpts = (o = {}) => ({ viewport: { width: o.w || IPHONE.w, height: o.h || IPHONE.h }, screen: { width: IPHONE.w, height: IPHONE.h }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
const standaloneInit = "try{Object.defineProperty(navigator,'standalone',{get:function(){return true}})}catch(e){}";
async function insets(p, top, bottom, standalone) {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: 0, right: 0 } });
  if (standalone) await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: standalone ? 'standalone' : 'browser' }] }).catch(() => {});
  await p.evaluate(() => window.dispatchEvent(new Event('resize')));
  return cdp;
}
module.exports = { IPHONE, ctxOpts, standaloneInit, insets };
