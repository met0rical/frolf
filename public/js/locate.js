// Asks the phone for a precise position. Only runs while the player is waiting
// for a spot to be marked: nothing is followed in the background.

const GOOD = 5;        // metres: accurate enough to stop looking
const WORST = 30;      // metres: anything vaguer is no use for a throw
const LOOK = 10_000;   // how long to wait for a better fix
const GIVE_UP = 25_000;

const MESSAGES = {
  insecure: 'Your phone only shares its location with secure pages. Open the site with https:// at the start of the address.',
  missing: 'This browser cannot share your location. You can still score by hand.',
  denied: 'Location is turned off for this site. Allow it in your browser\'s site settings, and check that your phone lets the browser use your location. Then try again.',
  none: 'Your phone could not find you. Move away from trees or buildings, then try again.',
  vague: 'Your phone is only sharing a rough location. Turn on Precise Location for your browser in your phone\'s settings, then try again.',
};
const weak = (acc) => `The GPS signal is too weak here (within ${Math.round(acc)} m). Wait a moment in the open, then try again.`;

/**
 * Finds the player. Calls onProgress with the accuracy so far, in metres.
 * Returns { promise, stop }. The promise gives a spot, or an Error to show.
 */
export function locate(onProgress = () => {}) {
  let stop = () => {};
  const promise = new Promise((resolve, reject) => {
    const fail = (message) => reject(new Error(message));
    if (!globalThis.isSecureContext) return fail(MESSAGES.insecure);
    if (!navigator.geolocation) return fail(MESSAGES.missing);
    const began = Date.now();
    let best = null;
    let fixes = 0;
    let lookTimer;
    const finish = () => {
      stop();
      if (!best) return fail(MESSAGES.none);
      if (best.acc > 200) return fail(MESSAGES.vague);
      if (best.acc > WORST) return fail(weak(best.acc));
      resolve(best);
    };
    const watch = navigator.geolocation.watchPosition(({ coords, timestamp }) => {
      if (timestamp < began - 2000) return; // left over from before the tap
      fixes += 1;
      if (!best || coords.accuracy < best.acc) {
        best = { lat: coords.latitude, lng: coords.longitude, acc: Math.round(coords.accuracy * 10) / 10, at: Date.now() };
      }
      onProgress(best.acc);
      // The first fix is often a poor one, so take at least two.
      if (best.acc <= GOOD && fixes > 1) return finish();
      lookTimer ??= setTimeout(finish, LOOK);
    }, (error) => {
      if (error.code === 1) { stop(); fail(MESSAGES.denied); } else if (!best) { stop(); fail(MESSAGES.none); }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: GIVE_UP });
    const giveUp = setTimeout(finish, GIVE_UP);
    stop = () => {
      navigator.geolocation.clearWatch(watch);
      clearTimeout(lookTimer);
      clearTimeout(giveUp);
    };
  });
  return { promise, stop: () => stop() };
}
