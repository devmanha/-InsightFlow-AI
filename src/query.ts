import type {Dataset,DataRow,Plan,Answer,Evidence,DocAnswer} from './types';
import {calculatePlan,validatePlan} from './engine.js';

export function compileSql(plan:Plan,d:Dataset):string{
 if(!validatePlan(plan,d))throw Error('Unsupported operation or unknown column');
 const id=(v:string)=>'"'+v.replaceAll('"','""')+'"';
 const functions={total:'SUM',average:'AVG',min:'MIN',max:'MAX'};
 const conditions:string[]=[];
 if(plan.filter){
  const f=plan.filter;
  // Quote literal values for an accurate, copyable SQL preview; the backend also binds them.
  conditions.push(id(f.column)+(f.op==='eq'?' = ':' <> ')+"'"+f.value.replaceAll("'","''")+"'");
 }
 const where=()=>conditions.length?' WHERE '+conditions.join(' AND '):'';
 if(plan.op==='count')return 'SELECT COUNT(*) AS value FROM dataset'+where()+';';
 const g=plan.group?(plan.period==='month'?'SUBSTR('+id(plan.group)+', 1, 7)':id(plan.group)):'';
 if(plan.op==='count_distinct')return 'SELECT COUNT(DISTINCT '+g+') AS value FROM dataset'+where()+';';
 const m=id(plan.metric!);
 if(plan.op.startsWith('group_')){
  conditions.push(m+' IS NOT NULL',id(plan.group!)+' IS NOT NULL');
  const limit=plan.op==='group_summary'?'':' LIMIT '+(plan.limit??1);
  const order=plan.op==='group_summary'&&d.dates.includes(plan.group!)?'group_name ASC':`value ${plan.op==='group_bottom'?'ASC':'DESC'}, group_name ASC`;
  return `SELECT ${g} AS group_name, ${functions[plan.aggregate??'total']}(${m}) AS value\nFROM dataset${where()}\nGROUP BY 1\nORDER BY ${order}${limit};`;
 }
 return `SELECT ${functions[plan.op as keyof typeof functions]}(${m}) AS value FROM dataset${where()};`;
}
export function previewQuery(plan:Plan,d:Dataset,rows:DataRow[]):Answer{
 const sql=compileSql(plan,d),result=calculatePlan(plan,d,rows);
 return {sql,columns:result.columns,rows:result.rows as Answer['rows'],record_count:rows.length,mode:'Browser calculation · SQL preview'};
}
const stop=new Set('a an the is are was were of in on for to and or with by from be been it its as at that this what which when where why how does do did can could should would will tell me about'.split(' '));
// Conservative normalization for common return-policy word forms, not invented answers.
const terms=(t:string)=> (t.toLowerCase().match(/[\p{L}\p{N}_]+/gu)||[]).filter(w=>w.length>1&&!stop.has(w)).map(w=>/^(returns|returned|returning)$/.test(w)?'return':w);
export function retrieve(text:string,question:string):Evidence[]{
 const words=text.trim().split(/\s+/),q=[...new Set(terms(question))],chunks:Evidence[]=[];
 if(!text.trim()||!q.length)return [];
 for(let i=0;i<words.length;i+=95){chunks.push({id:'S'+(chunks.length+1),text:words.slice(i,i+120).join(' '),word_start:i+1,score:0});if(i+120>=words.length)break}
 const counts=chunks.map(c=>{let m=new Map<string,number>();for(const w of terms(c.text))m.set(w,(m.get(w)||0)+1);return m});
 const n=chunks.length,avg=counts.reduce((a,c)=>a+[...c.values()].reduce((x,y)=>x+y,0),0)/n||1;
 return chunks.map((c,i)=>{const m=counts[i],len=[...m.values()].reduce((x,y)=>x+y,0);let score=0;for(const t of q){const f=m.get(t)||0;if(f){const df=counts.filter(c=>c.has(t)).length;score+=Math.log(1+(n-df+.5)/(df+.5))*f*2.2/(f+1.2*(.25+.75*len/avg))}}return {...c,score:Math.round(score*10000)/10000}}).filter(c=>c.score>0).sort((a,b)=>b.score-a.score||a.word_start-b.word_start).slice(0,3);
}
export function localDocAnswer(text:string,q:string):DocAnswer{
 const sources=retrieve(text,q);
 return {answer:sources.length?'Most relevant passages are shown below. Retrieval-only evidence; no generated answer.':'No relevant passages were found. Try words used in the document.',sources,citations:sources.map(s=>s.id),mode:'retrieval',insufficient:!sources.length};
}
export const sampleDocument=`InsightFlow Retail Operations Handbook — synthetic sample.

Returns and refunds: Customers may request a return within 14 calendar days after delivery. Items must be unused with their original packaging and invoice. The support team reviews the request within two business days. Approved refunds are processed to the original payment method within seven business days. Customized products cannot be returned unless damaged or defective.

Inventory management: Regional warehouses review stock levels every Monday. Products with fewer than 20 units trigger a replenishment review. The inventory team compares current stock, the previous month's sales, and supplier lead times before placing a purchase order. A supervisor must approve purchase orders above 50,000 INR.

Reporting: Business analysts submit a monthly performance report by the fifth working day of the following month. Required metrics are revenue, profit, units sold, return rate, and regional performance. All reports must clearly distinguish actual observed figures from estimates.

Data privacy: Use synthetic or anonymized business information for public demonstrations. Do not publish customer names, personal addresses, account numbers or internal credentials. Share reports only with authorized recipients. Remove unnecessary personal fields before importing data into an analytics tool.

Support escalation: Customer service resolves routine order questions. Escalate payment disputes, repeated delivery failures and suspected data breaches to the operations lead. Document the outcome in the case tracker.`;

export function browserEvaluation():import('./types').Evaluation{
 const raw=[['Revenue','Region'],[100,'North'],[200,'South'],[25,'South']];
 // Same synthetic fixture as the Python evaluator.
 const d:Dataset={headers:['Revenue','Region'],rows:raw.slice(1).map(r=>({Revenue:r[0],Region:r[1]})),numeric:['Revenue'],categorical:['Region'],dates:[],quality:{original:3,clean:3,empty:0,duplicates:0,missing:0}};
 const cases:[string,Plan,(string|number)[][]][]=[
 ['Total revenue',{op:'total',metric:'Revenue'},[[325]]],
 ['Top region',{op:'group_top',metric:'Revenue',group:'Region'},[['South',225]]],
 ['Record count',{op:'count'},[[3]]]];
 const checks=cases.map(([name,plan,expected])=>{const start=performance.now(),result=previewQuery(plan,d,d.rows).rows;return {name,passed:JSON.stringify(result)===JSON.stringify(expected),expected:JSON.stringify(expected),actual:JSON.stringify(result),latency_ms:Math.round(performance.now()-start)}});
 const start=performance.now(),e=retrieve(sampleDocument,'What is the return period?');
 checks.push({name:'Document evidence',passed:e.some(s=>s.text.includes('14 calendar days')),expected:'14 calendar days',actual:e.length?'Matched '+e.length+' evidence passage(s)':'No relevant evidence',latency_ms:Math.round(performance.now()-start)});
 return {mode:'browser',model:null,checks,passed:checks.filter(c=>c.passed).length,total:checks.length};
}
