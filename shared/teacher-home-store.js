(function (root) {
  'use strict';
  /* Where a teacher's Teacher Home layout is kept.
   *   - the database: b3Games/workspaces/<workspace>/teacherHomeLayout/<uid>  (so it follows the teacher to every device)
   *   - this device (localStorage): a copy, used when the database cannot be reached or does not allow the write yet
   * save() tells the page which one worked: 'cloud' or 'device'. Nothing here ever touches a class, a grant or a student. */
  function createStore(o) {
    var layoutLib = o.layoutLib, storage = o.storage, key = 'b3-teacher-home-layout-' + o.uid;
    var ref = o.db && o.uid ? o.db.ref('b3Games/workspaces/' + o.ws + '/teacherHomeLayout/' + o.uid) : null;
    function readLocal() {
      try { return layoutLib.normalize(JSON.parse(storage.getItem(key))); } catch (e) { return null; }
    }
    function writeLocal(layout) {
      try { if (layout) storage.setItem(key, JSON.stringify(layout)); else storage.removeItem(key); } catch (e) { /* private mode: cloud copy only */ }
    }
    return {
      key: key,
      load: function () {
        if (!ref) return Promise.resolve(readLocal());
        return Promise.resolve(ref.once('value')).then(function (snap) {
          var cloud = layoutLib.normalize(snap && snap.val());
          if (cloud) { writeLocal(cloud); return cloud; }
          return readLocal();
        }).catch(function () { return readLocal(); });
      },
      save: function (layout) {
        var clean = layout ? layoutLib.normalize(layout) : null;
        writeLocal(clean);
        if (!ref) return Promise.resolve('device');
        var done = clean ? ref.set(Object.assign({}, clean, { updatedAt: o.now ? o.now() : Date.now() })) : ref.remove();
        return Promise.resolve(done).then(function () { return 'cloud'; }, function () { return 'device'; });
      }
    };
  }
  var api = { createStore: createStore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.B3TeacherHomeStore = api;
})(typeof window !== 'undefined' ? window : globalThis);
