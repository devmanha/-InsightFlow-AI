import test from 'node:test';
import assert from 'node:assert/strict';
import {clean} from '../src/engine.js';
import {compileSql,previewQuery,retrieve,localDocAnswer,sampleDocument} from '../src/query.ts';
const d=clean([['Revenue','Region'],[10,'North'],[20,'South'],[2,'South'],['','North']]);
test('SQL preview compiles only allowed functions',()=>assert.equal(compileSql({op:'total',metric:'Revenue'},d),'SELECT SUM("Revenue") AS value FROM dataset;'));
test('SQL preview rejects unrecognized columns',()=>assert.throws(()=>compileSql({op:'total',metric:'secret'},d)));
test('group result preview matches underlying dataset',()=>assert.deepEqual(previewQuery({op:'group_top',metric:'Revenue',group:'Region'},d,d.rows).rows,[['South',22]]));
test('browser retrieval returns source passages',()=>assert.ok(retrieve(sampleDocument,'What is the return period?').some(s=>s.text.includes('14 calendar days'))));
test('browser retrieval abstains with no matches',()=>assert.equal(localDocAnswer(sampleDocument,'quantum astrophysical reactor').insufficient,true));
import {browserEvaluation} from '../src/query.ts';
test('browser evaluation runs 4 real deterministic checks',()=>{
 const e=browserEvaluation();
 assert.equal(e.mode,'browser');assert.equal(e.passed,4);assert.equal(e.total,4);assert.equal(e.model,null);
});
