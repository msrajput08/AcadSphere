export function projectile(speed, angle, gravity=9.80665, count=41) {
  if (![speed,angle,gravity,count].every(Number.isFinite)||speed<=0||speed>10000||angle<=0||angle>=90||gravity<=0||gravity>1000||!Number.isInteger(count)||count<2||count>1001) throw new RangeError("Use positive speed and gravity, angle between 0 and 90 degrees, and 2–1001 samples.");
  const a=angle*Math.PI/180, vx=speed*Math.cos(a),vy=speed*Math.sin(a), duration=2*vy/gravity;
  const points=Array.from({length:count},(_,i)=>{const t=duration*i/(count-1);return {t,x:vx*t,y:Math.max(0,vy*t-gravity*t*t/2)}});
  return {duration,range:vx*duration,height:vy*vy/(2*gravity),points};
}

export function ohmsLaw(voltage,resistance) {
  if(!Number.isFinite(voltage)||!Number.isFinite(resistance)||Math.abs(voltage)>1e6||resistance<1e-6||resistance>1e12)throw new RangeError("Use finite voltage within ±1 MV and resistance from 1 µΩ to 1 TΩ.");
  return {current:voltage/resistance,power:voltage*voltage/resistance};
}

export function verifyDraft(draft, headings, minWords=0,maxWords=1000000) {
  if(typeof draft!=="string"||!Array.isArray(headings)||!headings.every(x=>typeof x==="string"&&x.trim())||!Number.isInteger(minWords)||!Number.isInteger(maxWords)||minWords<0||maxWords<minWords||draft.length>2000000) throw new RangeError("Invalid draft or requirements.");
  const norm=s=>s.normalize("NFKC").trim().replace(/\s+/g," ").toLocaleLowerCase("en");
  const present=draft.split(/\r?\n/).map(l=>l.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)).filter(Boolean).map(m=>norm(m[1]));
  const words=(draft.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)||[]).length;
  return {words,checks:[{requirement:"Word count (including headings)",status:words>=minWords&&words<=maxWords?"pass":"issue",evidence:String(words)+" words; required "+minWords+"–"+maxWords},...headings.map(h=>({requirement:"Heading: "+h,status:present.includes(norm(h))?"pass":"issue",evidence:present.includes(norm(h))?"Matching Markdown heading found":"No exact Markdown heading found"})),{requirement:"Academic correctness and rubric judgment",status:"manual",evidence:"Not assessed by deterministic text checks"}]};
}

export function buildReport(title,sections) {
  if(typeof title!=="string"||!title.trim()||/[\r\n]/.test(title)||!Array.isArray(sections)||!sections.length||!sections.every(s=>typeof s.heading==="string"&&s.heading.trim()&&!/[\r\n]/.test(s.heading)&&typeof s.body==="string"))throw new TypeError("A title and named sections are required.");
  return "# "+title.trim()+"\n\n"+sections.map(s=>"## "+s.heading.trim()+"\n\n"+s.body.trim()).join("\n\n")+"\n";
}

export function scoreRubric(criteria) {
  if(!Array.isArray(criteria)||!criteria.length||!criteria.every(x=>typeof x.label==="string"&&x.label.trim()&&Number.isFinite(x.max)&&x.max>0&&Number.isFinite(x.score)&&x.score>=0&&x.score<=x.max))throw new RangeError("Each criterion needs a name and a score from zero to its maximum.");
  const maximum=criteria.reduce((s,x)=>s+x.max,0),total=criteria.reduce((s,x)=>s+x.score,0);
  if(!Number.isFinite(maximum)||!Number.isFinite(total))throw new RangeError("Total exceeds numeric range.");
  return {total,maximum,percent:100*(total/maximum)};
}
