'use strict';
// classActivityServe with the natural voice: the function in class-activities.js, unchanged, and an uploaded activity (ad_...) also gets the
// script of class-activities-voice.cjs. It is a file of its own so that the voice changes only this function: class-activities-core.cjs is
// also part of classActivities and teacherLabs. The same file is kept, byte for byte, in backend/functions and backend/functions-staging.
const { onRequest } = require('firebase-functions/v2/https');
const served = require('./class-activities').classActivityServe;
const voice = require('./class-activities-voice.cjs');

function withVoice(serve) {
  return (req, res) => {
    if (/^\/a\/ad_/.test(req.path || '')) {
      const send = res.send;
      res.send = body => { res.send = send; return res.send(res.statusCode === 200 ? voice.inject(body) : body); };
    }
    return serve(req, res);
  };
}
exports.withVoice = withVoice;
exports.classActivityServe = onRequest({ region: 'us-central1', maxInstances: 20, memory: '512MiB', timeoutSeconds: 30 }, withVoice(served));
