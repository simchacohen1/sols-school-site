const test=require('node:test');
const assert=require('node:assert/strict');
const path='../backend/functions-staging/staging-cors.cjs';

function load(env){
  const saved={d:process.env.B3_STAGING_DEPLOYMENT,p:process.env.GCLOUD_PROJECT};
  for(const k of ['B3_STAGING_DEPLOYMENT','GCLOUD_PROJECT'])delete process.env[k];
  Object.assign(process.env,env);
  delete require.cache[require.resolve(path)];
  const mod=require(path);
  return {mod,restore(){if(saved.d===undefined)delete process.env.B3_STAGING_DEPLOYMENT;else process.env.B3_STAGING_DEPLOYMENT=saved.d;if(saved.p===undefined)delete process.env.GCLOUD_PROJECT;else process.env.GCLOUD_PROJECT=saved.p;}};
}
const allows=(list,origin)=>list.some(o=>o instanceof RegExp?o.test(origin):o===origin);

test('staging project accepts any preview channel without a hand-made list',()=>{
  const {mod,restore}=load({GCLOUD_PROJECT:'fun-torah-tools-staging'});
  try{
    const list=mod.corsForProductionOrigins(['https://funtorahtools.com']);
    assert.ok(allows(list,'https://fun-torah-tools-staging.web.app'));
    assert.ok(allows(list,'https://fun-torah-tools-staging--claude-brand-new-branch-ab12cd34.web.app'));
    assert.ok(!allows(list,'https://funtorahtools.com'));
    assert.ok(!allows(list,'https://evil.web.app'));
    assert.ok(!allows(list,'https://fun-torah-tools-staging--x.web.app.evil.com'));
    assert.ok(!allows(list,'http://fun-torah-tools-staging--x-1.web.app'));
    assert.ok(!allows(list,'https://other-project--x-1.web.app'));
  }finally{restore()}
});

test('the flag alone also turns on staging origins',()=>{
  const {mod,restore}=load({B3_STAGING_DEPLOYMENT:'true'});
  try{assert.ok(allows(mod.corsForProductionOrigins([]),'https://fun-torah-tools-staging--a-b1.web.app'))}finally{restore()}
});

test('production project keeps its own origins and never allows staging previews',()=>{
  const {mod,restore}=load({GCLOUD_PROJECT:'b3-games'});
  try{
    const list=mod.corsForProductionOrigins(['https://funtorahtools.com']);
    assert.deepEqual(list,['https://funtorahtools.com']);
    assert.equal(mod.isStagingOrigin('https://fun-torah-tools-staging--a-b1.web.app'),true);
    assert.equal(mod.isStagingDeployment(),false);
  }finally{restore()}
});
