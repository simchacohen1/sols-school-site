'use strict';
// Test helper: every arcade game id set open by default, for tests that are not about the open/closed rule itself.
const policy = require('../backend/functions/arcade-open-policy.cjs');
module.exports = Object.fromEntries(policy.ITEMS.filter(item => item.group === 'game').map(item => [item.id, true]));
