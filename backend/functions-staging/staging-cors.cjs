'use strict';

const STAGING_PROJECT = 'fun-torah-tools-staging';
const STAGING_ORIGIN = 'https://fun-torah-tools-staging.web.app';
// Any Hosting preview channel of the staging project (fun-torah-tools-staging--<channel>-<hash>.web.app).
// Sessions deploy previews freely, so there is no hand-made list to keep up to date.
const PREVIEW_ORIGIN = /^https:\/\/fun-torah-tools-staging--[a-z0-9-]+\.web\.app$/;

// True when this code is running in (or being deployed to) the staging project. The project id is set by Firebase
// itself, so the rule below survives a deploy even if the B3_STAGING_DEPLOYMENT variable is missing.
function isStagingDeployment() {
  return process.env.B3_STAGING_DEPLOYMENT === 'true' || process.env.GCLOUD_PROJECT === STAGING_PROJECT;
}

function isStagingOrigin(origin) {
  const value = String(origin || '');
  return value === STAGING_ORIGIN || PREVIEW_ORIGIN.test(value);
}

function corsForProductionOrigins(origins) {
  if (isStagingDeployment()) return [STAGING_ORIGIN, PREVIEW_ORIGIN];
  return origins.slice();
}

module.exports = { STAGING_PROJECT, STAGING_ORIGIN, PREVIEW_ORIGIN, isStagingDeployment, isStagingOrigin, corsForProductionOrigins };
