import test from 'node:test';
import assert from 'node:assert/strict';
import {sample,clean,parseCSV,planQuestion,mayUseModel} from '../src/engine.js';
const d=clean(sample());

test('questions naming a data value never reach the model',()=>{
  for(const q of ['Revenue from North','North revenue','Revenue of Electronics','notebooks revenue','Home and Living revenue','What did we earn from the North region?','Revenue from Mars'])
    assert.equal(mayUseModel(q,d),false,q);
  assert.equal(mayUseModel('compare revenue by region',d),true);
});
test('total revenue from North applies the filter',()=>{
  assert.deepEqual(planQuestion('total revenue from North',d).filter,{column:'Region',value:'North',op:'eq'});
});
test('Indian and western digit grouping are numbers, decimal commas are not',()=>{
  const x=clean(parseCSV('Region,Sales\nA,"1,00,000"\nB,"2,500,000"\nC,"₹12,34,567.50"'));
  assert.deepEqual(x.rows.map(r=>r.Sales),[100000,2500000,1234567.5]);
  assert.deepEqual(clean(parseCSV('Region;Sales\nA;10,5')).numeric,[]);
});

import {categoricalRows, calculatePlan} from '../src/engine.js';
test('short unknown value filters are never sent to model',()=>{
 for(const q of ['Mars revenue','New Zealand revenue','Revenue of Mars','Total revenue of Mars','Total Mars revenue','Revenue from Mars'])
   assert.equal(mayUseModel(q,d),false,q);
});
test('categorical rows are projected from all data, with no numeric measures',()=>{
 const x=clean(parseCSV('Region,Category,Revenue\nNorth,Electronics,100\nSouth,,200'));
 assert.deepEqual(categoricalRows(x),[{Region:'North',Category:'Electronics'},{Region:'South',Category:''}]);
 assert.deepEqual(categoricalRows(clean(parseCSV('Revenue\n100\n200'))),[{},{}]);
});
test('three requested filter phrasings use exact values and correct totals',()=>{
 const x=clean(parseCSV('Region,Category,Revenue\nNorth,Electronics,100\nSouth,Clothes,200\nNorth,Clothes,50'));
 for(const [q,expected] of [['Revenue from North',150],['North revenue',150],['Revenue of Electronics',100]]){
   const p=planQuestion(q,x);
   assert.ok(p.filter,q);
   assert.deepEqual(calculatePlan(p,x,x.rows).rows,[[expected]],q);
   assert.equal(mayUseModel(q,x),false,q);
 }
});
