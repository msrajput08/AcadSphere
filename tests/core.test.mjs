import {projectile,ohmsLaw,verifyDraft,buildReport,scoreRubric} from '../public/core.mjs';
function runChecks() {
 const near=(a,b)=>Math.abs(a-b)<1e-9;
 const assert=(condition,name)=>{if(!condition)throw Error(name);return name};
 const rejects=(fn)=>{try{fn();return false}catch{return true}};
 const p=projectile(10,45,10,3);
 const report=buildReport("Motion",[{heading:"Results",body:"Simulated range: 10 m."}]);
 return [assert(near(p.range,10),"projectile analytical range"),assert(near(p.height,2.5),"projectile analytical apex"),assert(near(p.points[2].y,0),"projectile lands"),assert(rejects(()=>projectile(10,90)),"invalid angle rejected"),assert(ohmsLaw(12,6).current===2,"Ohm current"),assert(ohmsLaw(12,6).power===24,"Ohm power"),assert(rejects(()=>ohmsLaw(12,0)),"zero resistance rejected"),assert(verifyDraft(report,["Results"]).checks[1].status==="pass","generated report heading recognized"),assert(verifyDraft("Results in prose",["Results"]).checks[1].status==="issue","prose not mistaken for heading"),assert(verifyDraft("one two",[],3,5).checks[0].status==="issue","word count range"),assert(verifyDraft("",[]).checks.at(-1).status==="manual","academic judgment remains manual"),assert(scoreRubric([{label:"A",max:10,score:5},{label:"B",max:30,score:30}]).percent===87.5,"rubric weighted by maximum marks"),assert(rejects(()=>scoreRubric([{label:"A",max:10,score:11}])),"invalid score rejected")];
}
for(const name of runChecks()) console.log('PASS '+name);
