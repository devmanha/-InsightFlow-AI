export type Cell = string | number;
export type DataRow = Record<string,Cell>;
export type Dataset = {profile?:'uci-real-retail';headers:string[];rows:DataRow[];numeric:string[];categorical:string[];dates:string[];quality:{original:number;clean:number;duplicates:number;empty:number;missing:number}};
export type Op = 'count'|'count_distinct'|'total'|'average'|'min'|'max'|'group_top'|'group_bottom'|'group_summary';
export type Aggregate = 'total'|'average'|'min'|'max';
export type Plan = {op:Op;metric?:string|null;group?:string|null;aggregate?:Aggregate|null;period?:'month'|null;limit?:number|null;filter?:{column:string;op:'eq'|'neq';value:string}|null};
export type Answer = {sql:string;columns:string[];rows:(string|number|null)[][];record_count:number;mode:string};
export type Evidence = {id:string;text:string;word_start:number;score:number};
export type DocAnswer = {answer:string;citations:string[];sources:Evidence[];mode:string;insufficient:boolean;retrieval_method?:string};
export type Backend = {backend_available:boolean;llm_enabled:boolean;llm_ready:boolean;model:string|null;embedding_model?:string|null;embedding_ready?:boolean;ollama_reachable?:boolean;installed_models?:string[]};

export type EvaluationCheck = {name:string;passed:boolean;expected:string;actual:string;latency_ms:number};
export type Evaluation = {mode:'offline'|'live'|'browser';model:string|null;checks:EvaluationCheck[];passed:number;total:number};
