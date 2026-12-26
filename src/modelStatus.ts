import type {Backend} from './types';

export type ModelFeedback={tone:'success'|'warning'|'error';message:string;checkedAt?:string};

export async function fetchBackendStatus(fetcher:typeof fetch=fetch,timeoutMs=8000):Promise<Backend>{
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const response=await fetcher('/api/status',{headers:{Accept:'application/json'},cache:'no-store',signal:controller.signal});
  if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('Python backend is unavailable.');
  const status=await response.json();
  if(status?.backend_available!==true||typeof status.ollama_reachable!=='boolean'||typeof status.llm_ready!=='boolean'||!Array.isArray(status.installed_models)||!status.installed_models.every((name:unknown)=>typeof name==='string'))throw Error('The backend returned an invalid status.');
  return status as Backend;
 }finally{clearTimeout(timeout)}
}

export function refreshFeedback(status:Backend,checkedAt=new Date().toLocaleTimeString()):ModelFeedback{
 if(!status.ollama_reachable)return {tone:'error',message:'Python is connected, but Ollama is unavailable. Open Ollama and try again.',checkedAt};
 const count=status.installed_models?.length??0;
 if(!count)return {tone:'warning',message:'Model list refreshed. No installed models found.',checkedAt};
 return {tone:'success',message:`Model list refreshed. ${count} ${count===1?'model':'models'} found.`,checkedAt};
}

export function modelSelection(draft:string,configured:string|null|undefined,names:string[],preserveDraft:boolean):string{
 const offered=(name:string|null|undefined)=>name?(names.includes(name)?name:names.includes(name+':latest')?name+':latest':null):'';
 const current=offered(draft);
 if(preserveDraft&&current!==null)return current;
 return offered(configured)??'';
}
