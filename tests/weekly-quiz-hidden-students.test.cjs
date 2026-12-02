const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
// Runs the real hide-rule code from weekly-quiz/teacher.html.
const html=fs.readFileSync(require('node:path').join(__dirname,'..','weekly-quiz','teacher.html'),'utf8');
const code=html.slice(html.indexOf('const TEST_WORD='),html.indexOf('function asArray(v)'));
function make(labels={}){
  const ctx={CLASS_ROSTERS:{},roster:{}};Object.keys(labels).forEach(k=>{ctx.CLASS_ROSTERS[k]={label:labels[k]};});
  vm.createContext(ctx);vm.runInContext(code,ctx);return ctx;
}
const boys=[{id:'test_boy_1',name:'Test Boy 1'},{id:'test_boy_2',name:'Test Boy 2'}];
test('a class named "testing" keeps its test boys',()=>{
  const c=make({testing:'testing'});
  assert.equal(boys.some(b=>c.isHiddenStudent(b.id,'testing',b.name)),false);
});
test('a class whose NAME says test keeps them even with a different id',()=>{
  const c=make({abc123:'Mr X Test Class'});
  assert.equal(c.isHiddenStudent('test_boy_1','abc123','Test Boy 1'),false);
});
test('a class made only of test-looking boys is a test class',()=>{
  const c=make({k1:'Grade 5'});c.markTestOnlyClass('k1',boys.concat([{id:'simcha_cohen',name:'Simcha'}]));
  assert.equal(c.isHiddenStudent('test_boy_1','k1','Test Boy 1'),false);
});
test('a real class still hides test accounts, and simcha_cohen is always hidden',()=>{
  const c=make({et:'B3 ET'});c.markTestOnlyClass('et',[{id:'a_b',name:'A B'},boys[0]]);
  assert.equal(c.isHiddenStudent('test_boy_1','et','Test Boy 1'),true);
  assert.equal(c.isHiddenStudent('a_b','et','A B'),false);
  assert.equal(c.isHiddenStudent('simcha_cohen','testing','x'),true);
});
test('a class that stops being all-test is re-evaluated',()=>{
  const c=make({k1:'Grade 5'});c.markTestOnlyClass('k1',boys);
  c.markTestOnlyClass('k1',boys.concat([{id:'real_boy',name:'Real Boy'}]));
  assert.equal(c.isHiddenStudent('test_boy_1','k1','Test Boy 1'),true);
});
