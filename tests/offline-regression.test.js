import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseCSV,clean,planQuestion,answerPlan,validatePlan,unsupportedQuestion} from '../src/engine.js';
import {previewQuery,retrieve,localDocAnswer,compileSql} from '../src/query.ts';
const cases=JSON.parse(readFileSync(new URL('./offline_cases.json',import.meta.url),'utf8'));
const d=clean(parseCSV(cases.csv));
for(const c of cases.questions)test(c.name,()=>{
 const plan=planQuestion(c.question,d,'Revenue','Region');
 assert.deepEqual(plan,c.plan);
 if(c.expected===null){assert.equal(answerPlan(plan,d,d.rows),unsupportedQuestion);return;}
 const result=previewQuery(plan,d,d.rows);
 assert.deepEqual(result.rows,c.expected);
 const answer=answerPlan(plan,d,d.rows);
 assert.notEqual(answer,unsupportedQuestion);
 for(const row of result.rows){
  if(row.length===2)assert.ok(answer.includes(String(row[0])));
  assert.ok(answer.includes(new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(row.at(-1))));
 }
});
for(const c of cases.imports)test(c.name,()=>{
 const data=clean(parseCSV(c.csv));
 assert.deepEqual(data.headers,['Item','Revenue']);assert.deepEqual(data.numeric,['Revenue']);
 assert.deepEqual(previewQuery(planQuestion('Total revenue',data),data,data.rows).rows,c.expected);
});
test('10. Return period matches plural Returns',()=>{
 const {text,question,expected}=cases.document;
 const result=localDocAnswer(text,question);
 assert.equal(result.insufficient,false);assert.equal(result.mode,'retrieval');
 assert.ok(result.sources.some(s=>s.text.includes(expected)));
 assert.equal(retrieve('Completely unrelated text.',question).length,0);
});
test('Ambiguous filter value does not guess a field',()=>{
 const data=clean([['Region','Product','Revenue'],['North','A',10],['South','North',30]]);
 assert.equal(planQuestion('Total revenue in North',data),null);
 assert.deepEqual(previewQuery(planQuestion('Total revenue in Region North',data),data,data.rows).rows,[[10]]);
});
test('Ambiguous month does not guess a date field',()=>{
 const data=clean([['Order Date','Ship Date','Revenue'],['2025-01-01','2025-02-02',10]]);
 assert.equal(planQuestion('Which month has the highest revenue?',data),null);
});
test('Filter values and identifiers are safely escaped',()=>{
 const data=clean([['Region','Revenue'],["O'Brien",20],['South',30]]);
 const p=planQuestion("total revenue in O'Brien",data);
 assert.match(compileSql(p,data),/WHERE "Region" = 'O''Brien'/);
 assert.deepEqual(previewQuery(p,data,data.rows).rows,[[20]]);
});
test('Filters respect the currently selected subset; empty totals are null',()=>{
 const p=planQuestion('Total revenue in North',d);
 assert.deepEqual(previewQuery(p,d,d.rows.filter(r=>r.Region==='South')).rows,[[null]]);
 assert.match(answerPlan(p,d,d.rows.filter(r=>r.Region==='South')),/No numeric/);
});
test('Ranking ties are stable; bottom ranking honors limit',()=>{
 const data=clean([['Product','Revenue'],['Z',5],['A',5],['B',2]]);
 assert.deepEqual(previewQuery(planQuestion('Bottom 2 products by revenue',data),data,data.rows).rows,[['B',2],['A',5]]);
});
test('Grouped breakdown returns all groups; bad limits and filters rejected',()=>{
 const data=clean([['Category','Profit'],...Array.from({length:12},(_,i)=>['C'+i,i])]);
 assert.equal(previewQuery(planQuestion('Average profit by category',data),data,data.rows).rows.length,12);
 assert.equal(planQuestion('Top 0 categories by profit',data),null);
 assert.equal(validatePlan({op:'total',metric:'Profit',filter:{column:'Unknown',op:'neq',value:'x'}},data),false);
});
test('CSV quoted separators/newlines, ambiguous numbers and currency units',()=>{
 assert.deepEqual(parseCSV('A;B\r\n"x;y";"a\nb"'),[['A','B'],['x;y','a\nb']]);
 const ambiguous=clean([['Value'],['1,2'],['2,3']]);
 assert.deepEqual(ambiguous.numeric,[]);
 const mixed=clean([['Amount'],['$1'],['€2']]);
 assert.deepEqual(mixed.numeric,[]);
});

import {mayUseModel} from '../src/engine.js';
test('Rank request missing a space is normalized',()=>{
 const p=planQuestion('Top 2products by revenue',d);
 assert.equal(p.limit,2);
 assert.deepEqual(previewQuery(p,d,d.rows).rows,[['C',240],['D',230]]);
});
test('Do not use a model to guess rejected explicit filters or unknown measures',()=>{
 for(const q of ['What is the total salary?','What is total revenue excluding Atlantis?','Which month has the medium revenue?','Top 0 products by revenue','Total revenue by department']){
  assert.equal(planQuestion(q,d),null);
  assert.equal(mayUseModel(q,d),false);
 }
 assert.equal(mayUseModel('Which region is performing best in terms of revenue?',d),true);
 assert.equal(mayUseModel('Identify our strongest region by revenue',d),true);
});
