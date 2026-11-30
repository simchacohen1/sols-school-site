const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
// The server-side contribution tests (crash safety, refunds, repair) live in class-reward-crash-safety.test.cjs.
test('contribution uses the same spendable balance as displayed server balance',async()=>{
 const src=fs.readFileSync('student-rewards/student.js','utf8');
 let submitted=null;
 const goal={rewardId:'gimkit',modeVoting:true,remainingStudentCap:200};
 const ctx={state:{serverRewardBalance:100,student:{rewardBalance:0},classGoals:[goal],busy:false},teacherPreview:false,C:{toast(message,type){assert.notEqual(type,'error',message)}},isStoreOpen:()=>true,timeMs:()=>0,document:{getElementById:()=>({value:'25'})},render(){},clearContributionForms(){},loadActivityPointHistory:async()=>[],classRewardsApi:async(action,payload)=>{submitted={action,payload};return {goal,balance:75}},console};
 vm.runInNewContext(src.slice(src.indexOf('function spendableRewardBalance(){'),src.indexOf('function classGoalProgress(')),ctx);
 assert.equal(ctx.spendableRewardBalance(),100);
 vm.runInNewContext(src.slice(src.indexOf('async function contributeClassReward('),src.indexOf('async function redeem(')),ctx);
 await ctx.contributeClassReward('gimkit','input',{closest:()=>({querySelectorAll:()=>[{dataset:{gimkitMode:'blastball'}}]})});
 assert.equal(submitted.action,'contribute-class-reward');assert.equal(submitted.payload.amount,25);
 assert.equal(ctx.state.serverRewardBalance,75);assert.equal(ctx.state.student.rewardBalance,75);
 ctx.state.serverRewardBalance=null;ctx.state.student.rewardBalance=40;assert.equal(ctx.spendableRewardBalance(),40);
});
