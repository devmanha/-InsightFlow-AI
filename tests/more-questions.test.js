import test from 'node:test';
import assert from 'node:assert/strict';
import {sample,clean,parseCSV,planQuestion,calculatePlan} from '../src/engine.js';
const d=clean(sample());

test('short filtered questions are understood',()=>{
  for(const q of ['North revenue','Revenue of North','Revenue from North','total revenue of North','total North revenue'])
    assert.deepEqual(planQuestion(q,d),{op:'total',metric:'Revenue',filter:{column:'Region',value:'North',op:'eq'}},q);
});
test('compare and per questions group the measure',()=>{
  for(const q of ['compare revenue by region','revenue by region'])
    assert.equal(planQuestion(q,d).aggregate,'total',q);
  assert.equal(planQuestion('average revenue per region',d).aggregate,'average');
});
test('unknown words are still refused',()=>{
  for(const q of ['Revenue','Mars revenue','revenue of Mars','North salary','compare salary by region','North South revenue'])
    assert.equal(planQuestion(q,d),null,q);
});
test('number labels such as Class are groups',()=>{
  const m=clean(parseCSV('Name,Class,Marks\nAman,10,85\nSara,10,92\nRiya,9,78'));
  const p=planQuestion('average Marks by Class',m);
  assert.deepEqual(calculatePlan(p,m,m.rows).rows,[['10',88.5],['9',78]]);
});
