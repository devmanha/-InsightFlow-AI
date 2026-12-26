import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchBackendStatus,refreshFeedback,modelSelection} from '../src/modelStatus.ts';
const base={backend_available:true,llm_enabled:true,llm_ready:true,model:'qwen',ollama_reachable:true,installed_models:['qwen']};
const response=(value,init={})=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'},...init});
test('model refresh reads fresh server status with no cache',async()=>{
 const fromServer={...base,installed_models:['qwen','embed']};
 const fetched=await fetchBackendStatus(async(url,options)=>{
  assert.equal(url,'/api/status');assert.equal(options.cache,'no-store');assert.ok(options.signal);
  return response(fromServer);
 });
 assert.deepEqual(fetched,fromServer);
 assert.deepEqual(refreshFeedback(fetched,'18:01:42'),{tone:'success',message:'Model list refreshed. 2 models found.',checkedAt:'18:01:42'});
});
test('refresh confirms even an unchanged one-model list',()=>{
 assert.equal(refreshFeedback(base).message,'Model list refreshed. 1 model found.');
});
test('refresh distinguishes unavailable Ollama and an empty catalog',()=>{
 assert.equal(refreshFeedback({...base,ollama_reachable:false}).tone,'error');
 assert.equal(refreshFeedback({...base,installed_models:[]}).tone,'warning');
});
test('refresh rejects HTTP, malformed, and static site responses',async()=>{
 await assert.rejects(fetchBackendStatus(async()=>response(base,{status:503})),/unavailable/);
 await assert.rejects(fetchBackendStatus(async()=>response({backend_available:true})),/invalid status/);
 await assert.rejects(fetchBackendStatus(async()=>new Response('<html>')),/unavailable/);
});
test('refresh uses an abortable request and handles an unreachable backend',async()=>{
 await assert.rejects(fetchBackendStatus(async(_url,options)=>new Promise((resolve,reject)=>{
  options.signal.addEventListener('abort',()=>reject(options.signal.reason),{once:true});
 }),5),/abort/i);
});
test('refresh preserves available unsaved selections and normalizes latest aliases',()=>{
 assert.equal(modelSelection('new','qwen',['qwen','new'],true),'new');
 assert.equal(modelSelection('missing','qwen',['qwen'],true),'qwen');
 assert.equal(modelSelection('','qwen',['qwen'],true),'');
 assert.equal(modelSelection('','qwen',['qwen:latest'],false),'qwen:latest');
 assert.equal(modelSelection('removed','other',[],true),'');
});
