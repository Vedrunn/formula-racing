// Minimal stand-in for the film's `W` helper object, which car.js expects (it only needs mulberry + the car list).
// The film's 1920x1080 offline renderer is not used here; the game owns its own renderer.
(function () {
  THREE.ColorManagement.legacyMode = false; // r149: keep textures/colours in the same space the film used
  window.W = {
    carList: [],
    mulberry: (a) => () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
})();
