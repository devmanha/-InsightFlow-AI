// Count separators in the first logical record, ignoring quoted content.
export function parseCSV(text) {
 text=text.replace(/^\uFEFF/,'');
 const counts=new Map([ [',',0],[';',0],['\t',0] ]); let quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"')i++;else quoted=!quoted;}
  else if(!quoted){if(c==='\r'||c==='\n')break;if(counts.has(c))counts.set(c,counts.get(c)+1);}
 }
 const choices=[...counts].filter(([,n])=>n>0);
 if(choices.length<=1)return parseDelimited(text,choices[0]?.[0]||',');
 const plausible=choices.map(([sep])=>parseDelimited(text,sep)).filter(rows=>rows.slice(1).filter(r=>r.some(v=>v.trim())).every(r=>r.length===rows[0].length));
 if(plausible.length!==1)throw Error('Ambiguous CSV delimiter. Use a comma, semicolon or tab consistently and quote fields containing separators.');
 return plausible[0];
}
function parseDelimited(text,delimiter) {
 const rows=[]; let row=[], cell='', q=false;
 for(let i=0;i<text.length;i++){const c=text[i]; if(q){if(c==='"' && text[i+1]==='"'){cell+='"';i++}else if(c==='"')q=false;else cell+=c;}else if(c==='"'&&cell==='')q=true;else if(c===delimiter){row.push(cell);cell=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell=''}else cell+=c;}
 if(q)throw Error('Unclosed quotation mark in CSV.');if(cell!==''||row.length){row.push(cell);rows.push(row)}return rows;
}
// Accept decimal/scientific numbers and conventional thousands separators.
 // Currency symbols can decorate a number; ambiguous decimal commas and mixed currencies stay text.
function parseNumber(value){
 const m=String(value).match(/^([+-]?)\s*([$€£₹]?)\s*([+-]?)\s*((?:(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3}|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i);
 if(!m||(m[1]&&m[3]))return null;
 const n=Number((m[1]||m[3])+m[4].replaceAll(',',''));
 return Number.isFinite(n)?{value:n,currency:m[2]}:null;
}
export function clean(raw){
 if(!Array.isArray(raw)||raw.length<2)throw Error('The file needs a header and at least one data row.');
 const used=new Set(), headers=raw[0].map((v,i)=>{let name=String(v??'').trim()||'Column '+(i+1),base=name,n=2;while(used.has(name))name=base+' '+n++;used.add(name);return name});
 if(headers.length>100)throw Error('Please use at most 100 columns.'); if(raw.length>50001)throw Error('Please use at most 50,000 rows.');
 let empty=0,duplicates=0,missing=0,seen=new Set(),rows=[];
 for(const r of raw.slice(1)){if(r.length>headers.length&&r.slice(headers.length).some(v=>String(v??'').trim()!==''))throw Error('A row has more fields than the header. Check CSV delimiters.');const vals=headers.map((_,i)=>String(r[i]??'').trim());if(vals.every(v=>v==='')){empty++;continue}const key=JSON.stringify(vals);if(seen.has(key)){duplicates++;continue}seen.add(key);missing+=vals.filter(v=>v==='').length;rows.push(Object.fromEntries(headers.map((h,i)=>[h,vals[i]])))}
 if(!rows.length)throw Error('No nonempty records found.');
 let numeric=[],categorical=[],dates=[];
 for(const h of headers){let vals=rows.map(r=>r[h]).filter(v=>v!=='');const parsed=vals.map(parseNumber), currencies=new Set(parsed.map(p=>p?.currency).filter(Boolean));if(vals.length&&!/^(class|grade|std|standard|semester|year|batch|roll.?(no|number)?)$/i.test(h)&&parsed.every(p=>p!==null)&&currencies.size<=1&&!/^(id|.*[ _]id|zip|postal.?code)$/i.test(h)){numeric.push(h);for(const r of rows)if(r[h]!=='')r[h]=parseNumber(r[h]).value;}else if(vals.length&&vals.every(v=>/^\d{4}-\d\d(?:-\d\d)?(?:T.*)?$/.test(v)&&Number.isFinite(Date.parse(v))))dates.push(h);else categorical.push(h)}
 const profile=realRetailProfile(headers,rows);
 return {headers,rows,numeric,categorical,dates,quality:{original:raw.length-1,clean:rows.length,duplicates,empty,missing},...(profile?{profile}:{})};
}
// Identify the bundled historical retail example by its cleaned content, not its filename
// or a generic Revenue header. The fingerprint is order-independent and used only for display metadata.
function realRetailProfile(headers,rows){
 const columns=['Date','Country','Product','Units','Revenue','Sales Lines'];
 if(headers.length!==columns.length||!columns.every(h=>headers.includes(h))||rows.length!==13515)return undefined;
 const canonical=rows.map(r=>JSON.stringify(columns.map(h=>r[h]))).sort().join('\n');
 let hash=0xcbf29ce484222325n;
 for(let i=0;i<canonical.length;i++)hash=BigInt.asUintN(64,(hash^BigInt(canonical.charCodeAt(i)))*0x100000001b3n);
 return hash===0xdedf5da159e7fc6an?'uci-real-retail':undefined;
}
export function sample(){let raw=[['Date','Region','Category','Product','Revenue','Profit','Units']];const regions=['North','South','East','West'],cats=['Electronics','Home & Living','Fashion','Office supplies'],products=['Headphones','Desk lamp','Backpack','Notebook'];for(let m=1;m<=12;m++)for(let i=0;i<16;i++){const r=i%4,c=Math.floor(i/4),units=5+((m*7+i*3)%15),revenue=units*(210+95*c+40*r)+m*260+(i%3)*170;raw.push([`2025-${String(m).padStart(2,'0')}-${String(i+2).padStart(2,'0')}`,regions[r],cats[c],products[c],revenue,Math.round(revenue*(.15+.035*c)),units])}raw.push([...raw[5]]);return raw}
export const fmt=n=>Number.isFinite(n)?new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(n):'—';
export const compact=n=>Number.isFinite(n)?new Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1}).format(n):'—';
export const isRealRetail=d=>d.profile==='uci-real-retail';
export const monthlyRecordLabel='monthly country–product record';
export function metricLabel(d,metric,operation){
 const label=(operation==='max'&&isRealRetail(d)?'Maximum':operation[0].toUpperCase()+operation.slice(1))+' '+metric;
 return isRealRetail(d)&&['average','max','min'].includes(operation)?label+' per '+monthlyRecordLabel:label;
}
export function metricFormat(d,metric,value,short=false){
 if(isRealRetail(d)&&metric==='Revenue'&&Number.isFinite(value)){
  return new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP',...(short?{notation:'compact',maximumFractionDigits:1}:{minimumFractionDigits:2,maximumFractionDigits:2})}).format(value);
 }
 return short?compact(value):fmt(value);
}
export function filterValuesFor(d,group){
 return group?[...new Set(d.rows.map(r=>String(r[group]??'')))].sort():[];
}
export function searchFilterValues(values,search,selected){
 const term=search.trim().toLowerCase();
 return term?values.filter(v=>'v:'+v===selected||(v||'(Missing)').toLowerCase().includes(term)):values;
}
export function breakdown(rows,metric,group,monthly){
 return groups(rows,metric,group,monthly).sort((a,b)=>monthly?compareText(a.name,b.name):b.value-a.value);
}
export function stats(rows,metric){const vs=rows.map(r=>r[metric]).filter(v=>typeof v==='number'&&Number.isFinite(v));let total=vs.reduce((a,b)=>a+b,0);return {count:rows.length,valid:vs.length,total:vs.length?total:null,average:vs.length?total/vs.length:null,min:vs.length?Math.min(...vs):null,max:vs.length?Math.max(...vs):null}}
export function groups(rows,metric,group,month=false){const map=new Map();for(const r of rows){const name=month?String(r[group]||'Missing').slice(0,7):String(r[group]||'(Missing)');const val=r[metric];if(!map.has(name))map.set(name,0);if(typeof val==='number'&&Number.isFinite(val))map.set(name,map.get(name)+val);else if(!metric)map.set(name,map.get(name)+1)}return [...map].map(([name,value])=>({name,value}));}
export function makeCSV(headers,rows){const f=v=>{let s=String(v??'');if(typeof v==='string'&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?'"'+s.replaceAll('"','""')+'"':s};return [headers.map(f).join(','),...rows.map(r=>headers.map(h=>f(r[h])).join(','))].join('\r\n')}
// Offline questions are deliberately a small, fully matched grammar.
// Dashboard selections are not substitutes for unknown measures or grouping fields.
const normalize=s=>String(s).trim().replace(/\s+/g,' ').toLowerCase();
const aliases=s=>{const n=normalize(s);return new Set([n,n.endsWith('y')?n.slice(0,-1)+'ies':n.endsWith('s')?n+'es':n+'s',...(n.endsWith('ies')?[n.slice(0,-3)+'y']:n.endsWith('s')?[n.slice(0,-1)]:[])])};
const resolve=(name,cols)=>{
 const n=normalize(name),exact=cols.filter(h=>normalize(h)===n);
 if(exact.length)return exact.length===1?exact[0]:null;
 const matches=cols.filter(h=>aliases(h).has(n));return matches.length===1?matches[0]:null;
};
const groupField=(name,d)=>{
 const group=resolve(name,[...d.categorical,...d.dates]);
 if(group)return {group};
 if(/^months?$/.test(normalize(name))&&d.dates.length===1)return {group:d.dates[0],period:'month'};
 return null;
};
const aggregation=name=>({total:'total',sum:'total',average:'average',mean:'average',min:'min',minimum:'min',max:'max',maximum:'max'})[name];
const measure=(name,d)=>resolve(name,d.numeric);
function filterField(text,d){
 // A qualified value is preferred, otherwise resolve against actual categorical values.
 let field=null,value=text.trim();
 const qualified=value.match(/^(.+?)\s*(?:=|\s+is\s+|\s+equals\s+)\s*(.+)$/i);
 if(qualified){field=resolve(qualified[1],d.categorical);if(!field)return null;value=qualified[2];}
 else{
  const candidates=d.categorical.filter(h=>normalize(value).startsWith(normalize(h)+' ')).sort((a,b)=>b.length-a.length);
  if(candidates.length){field=candidates[0];value=value.slice(field.length).trim();}
 }
 if(/^(['"]).*\1$/.test(value))value=value.slice(1,-1);
 const found=[];
 for(const column of field?[field]:d.categorical){
  const vals=new Set(d.rows.map(r=>r[column]).filter(v=>typeof v==='string'&&v!==''&&normalize(v)===normalize(value)));
  for(const v of vals)found.push({column,value:v});
 }
 return found.length===1?found[0]:null;
}
export function planQuestion(question,d,_metric,_group){
 let q=normalize(question).replace(/[?!.]+$/,'').trim();
 q=q.replace(/^(?:what (?:is|are) |show me |show |give me |calculate )?(?:the )?/,'');
 // Fix an unambiguous missing space in rank requests (e.g. Top 2products).
 q=q.replace(/^(top|bottom)\s+(\d+)(?=\p{L})/u,'$1 $2 ');
 let filter=null;
 // One exact categorical inclusion or exclusion. Unknown/complex predicates abstain.
 const fm=q.match(/^(.+?)\s+(excluding|except|without|not in|in|from|for|where)\s+(.+)$/);
 if(fm){
  const f=filterField(fm[3],d);
  if(f){filter={...f,op:/^(excluding|except|without|not in)$/.test(fm[2])?'neq':'eq'};q=fm[1].trim();}
  // If the full unfiltered question is not valid below, return null.
 }
 const finish=p=>{if(!p)return null;const plan=filter?{...p,filter}:p;return validatePlan(plan,d)?plan:null};
 let m=q.match(/^(?:how many|number of|count(?: of)?)\s+(.+?)(?:\s+are there)?$/);
 if(m){
  if(/^(?:rows?|records?|entries|observations|data points)$/.test(m[1]))return finish({op:'count'});
  const g=groupField(m[1].replace(/^(?:distinct|unique) /,''),d);
  return finish(g?{op:'count_distinct',...g}:null);
 }
 m=q.match(/^(top|bottom)\s+(?:(\d+)\s+)?(.+?)\s+by\s+(?:(total|sum|average|mean|min|minimum|max|maximum)\s+)?(.+)$/);
 if(m){
  const g=groupField(m[3],d),metric=measure(m[5],d),limit=m[2]?Number(m[2]):1;
  return finish(g&&metric?{op:m[1]==='top'?'group_top':'group_bottom',metric,...g,aggregate:aggregation(m[4])||'total',limit}:null);
 }
 m=q.match(/^which\s+(.+?)\s+(?:has|have|had)\s+(?:the\s+)?(highest|lowest|largest|smallest|most|least)\s+(?:(total|sum|average|mean|min|minimum|max|maximum)\s+)?(.+)$/);
 if(m){
  const g=groupField(m[1],d),metric=measure(m[4],d);
  return finish(g&&metric?{op:/^(lowest|smallest|least)$/.test(m[2])?'group_bottom':'group_top',metric,...g,aggregate:aggregation(m[3])||'total',limit:1}:null);
 }
 m=q.match(/^(total|sum|average|mean|min|minimum|max|maximum|highest|lowest|largest|smallest)\s+(?:of\s+)?(?:the\s+)?(.+?)(?:\s+by\s+(.+))?$/);
 if(m){
  const op=aggregation(m[1])||(/^(highest|largest)$/.test(m[1])?'max':'min'),metric=measure(m[2],d);
  if(metric){
  if(m[3]){const g=groupField(m[3],d);return finish(g?{op:'group_summary',aggregate:op,metric,...g}:null);}
  return finish({op,metric});
  }
 }
 // "compare revenue by region", "revenue by region", "average revenue per region"
 m=q.match(/^(?:compare )?(?:(total|sum|average|mean|min|minimum|max|maximum) )?(.+?) (?:by|per) (.+)$/);
 if(m){
  const metric=measure(m[2],d),g=groupField(m[3],d);
  if(metric&&g)return finish({op:'group_summary',aggregate:aggregation(m[1])||'total',metric,...g});
 }
 // "North revenue", "total revenue of Electronics", "revenue from North"
 m=q.match(/^(?:(total|sum|average|mean|min|minimum|max|maximum) )?(.+)$/);
 if(m){
  const op=aggregation(m[1])||'total',rest=m[2];
  if(filter){const metric=measure(rest,d);return metric?finish({op,metric}):null;}
  const found=[],add=(name,value)=>{const metric=measure(name,d),f=filterField(value,d);if(metric&&f)found.push({op,metric,filter:{...f,op:'eq'}})};
  const words=rest.split(' ');
  for(let i=1;i<words.length;i++)add(words.slice(i).join(' '),words.slice(0,i).join(' '));
  for(const o of rest.matchAll(/ of /g))add(rest.slice(0,o.index),rest.slice(o.index+4));
  if(found.length===1)return finish(found[0]);
 }
 return null;
}
const ops=['count','count_distinct','total','average','min','max','group_top','group_bottom','group_summary'];
const aggregates=['total','average','min','max'];
export function validatePlan(p,d){
 if(!p||!ops.includes(p.op))return false;
 const grouped=p.op.startsWith('group_'), distinct=p.op==='count_distinct', rank=p.op==='group_top'||p.op==='group_bottom';
 if((grouped||distinct)&&![...d.categorical,...d.dates].includes(p.group))return false;
 if(!grouped&&!distinct&&p.group!=null)return false;
 if(p.op!=='count'&&!distinct&&!d.numeric.includes(p.metric))return false;
 if((p.op==='count'||distinct)&&p.metric!=null)return false;
 if(p.period!=null&&(!(grouped||distinct)||p.period!=='month'||!d.dates.includes(p.group)))return false;
 if(p.aggregate!=null&&(!grouped||!aggregates.includes(p.aggregate)))return false;
 if(p.limit!=null&&(!rank||!Number.isInteger(p.limit)||p.limit<1||p.limit>1000))return false;
 if(p.filter!=null){
  const f=p.filter;
  if(!d.categorical.includes(f.column)||!['eq','neq'].includes(f.op)||typeof f.value!=='string'||!f.value||f.value.includes('\0')||f.value.length>10000)return false;
 }
 return true;
}
export const unsupportedQuestion='I cannot answer that question reliably using the available columns and supported operations. Check the field names and filters or try a simpler question.';
const present=v=>v!==null&&v!==undefined&&v!=='';
const numeric=v=>typeof v==='number'&&Number.isFinite(v);
const groupValue=(p,r)=>present(r[p.group])?(p.period==='month'?String(r[p.group]).slice(0,7):String(r[p.group])):null;
const compareText=(a,b)=>{const x=Array.from(a),y=Array.from(b);for(let i=0;i<Math.min(x.length,y.length);i++){const c=x[i].codePointAt(0)-y[i].codePointAt(0);if(c)return c;}return x.length-y.length;};
export function calculatePlan(p,d,rows){
 if(!validatePlan(p,d))throw Error(unsupportedQuestion);
 const selected=p.filter?rows.filter(r=>present(r[p.filter.column])&&(p.filter.op==='eq'?r[p.filter.column]===p.filter.value:r[p.filter.column]!==p.filter.value)):rows;
 const values=selected.filter(r=>numeric(r[p.metric]));
 if(p.op==='count')return {columns:['value'],rows:[[selected.length]],valid:selected.length};
 if(p.op==='count_distinct')return {columns:['value'],rows:[[new Set(selected.map(r=>groupValue(p,r)).filter(v=>v!==null)).size]],valid:selected.length};
 if(p.op.startsWith('group_')){
  const data=new Map();
  for(const r of values){const g=groupValue(p,r);if(g===null)continue;const list=data.get(g)||[];list.push(r[p.metric]);data.set(g,list);}
  const agg=p.aggregate||'total';
  let groups=[...data].map(([name,vs])=>[name,aggregateValues(vs,agg)]);
  groups.sort((a,b)=>p.op==='group_summary'&&d.dates.includes(p.group)?compareText(a[0],b[0]):(p.op==='group_bottom'?a[1]-b[1]:b[1]-a[1])||compareText(a[0],b[0]));
  if(p.op!=='group_summary')groups=groups.slice(0,p.limit??1);
  return {columns:['group_name','value'],rows:groups,valid:values.length};
 }
 return {columns:['value'],rows:[[aggregateValues(values.map(r=>r[p.metric]),p.op)]],valid:values.length};
}
function aggregateValues(vs,op){
 if(!vs.length)return null;
 if(op==='min'||op==='max')return vs.reduce((a,b)=>op==='min'?Math.min(a,b):Math.max(a,b));
 const sum=vs.reduce((a,b)=>a+b,0);
 return op==='average'?sum/vs.length:sum;
}
export function answerPlan(p,d,rows){
 if(!validatePlan(p,d))return unsupportedQuestion;
 const result=calculatePlan(p,d,rows),f=p.filter,suffix=f?` (${f.column} ${f.op==='eq'?'=':'excluding'} ${f.value})`:'';
 if(p.op==='count')return `There are ${fmt(result.rows[0][0])} records in the selected data${suffix}.`;
 if(p.op==='count_distinct')return `Distinct ${p.period==='month'?'months':p.group} (excluding missing values)${suffix}: ${fmt(result.rows[0][0])}.`;
 const agg=p.aggregate||'total';
 const aggregateLabel=isRealRetail(d)&&['average','max','min'].includes(agg)?metricLabel(d,p.metric,agg).replace(/^./,c=>c.toLowerCase()):agg+' '+p.metric;
 const title=aggregateLabel+' by '+(p.period==='month'?'month':p.group);
 if(p.op.startsWith('group_')){
  if(!result.rows.length)return 'No matching numeric values and non-missing groups.';
  return (p.op==='group_summary'?title:p.op==='group_top'?'Highest '+title:'Lowest '+title)+suffix+':\n'+result.rows.map(([name,val])=>`• ${name}: ${metricFormat(d,p.metric,val)}`).join('\n');
 }
 const value=result.rows[0][0];
 return value===null?'No numeric values match the current selection.':`${metricLabel(d,p.metric,p.op)}${suffix}: ${metricFormat(d,p.metric,value)} (based on ${fmt(result.valid)} ${isRealRetail(d)?'monthly country–product records with non-missing values':'non-missing values'}).`;
}

// If the strict parser rejected a recognizable grammar or a predicate, asking
// a language model to reinterpret it could discard a condition or guess a column.
// The model cannot apply filters, so a question naming a data value must not reach it.
export function categoryValues(d){
 return [...new Set(d.categorical.flatMap(h=>d.rows.map(r=>r[h])).filter(v=>typeof v==='string'&&v!==''))];
}
// Project every row onto the categorical columns so the backend can derive values itself.
export function categoricalRows(d){
 return d.rows.map(r=>Object.fromEntries(d.categorical.map(h=>[h,r[h]==null?null:String(r[h])])));
}
const words=s=>' '+normalize(s).normalize('NFC').replace(/&/g,' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim()+' ';
export function mentionsValue(question,d){
 const q=words(question);
 return categoryValues(d).some(v=>{const w=words(v).trimEnd();return w!==''&&(q.includes(w+' ')||q.includes(w+'s '))});
}
export function mayUseModel(question,d){
 if(!d||mentionsValue(question,d))return false;
 const q=normalize(question).replace(/[?!.]+$/,'').replace(/^(?:what (?:is|are) |show me |show |give me |calculate )?(?:the )?/,'').replace(/\bin terms of\b/g,'by').replace(/\bin (?:the |this |current )?dataset\b/g,'').trim();
 if(/\b(excluding|except|without|not in|where|in|for|from|since|last|next|past|quarter|q[1-4]|(?:19|20)\d\d|january|february|march|april|june|july|august|september|october|november|december|between|before|after|during|unless|only|median|medium|forecast|predict|projected)\b/.test(q))return false;
 // Unrecognized short value+measure or measure+of+value wording is unsafe for an unfiltered model.
 const plain=new Set(['total','sum','average','mean','min','minimum','max','maximum','highest','lowest','largest','smallest','how much','how much total','tell me','give me','show me','calculate','compare']);
 for(const field of d.numeric){
  const name=normalize(field).normalize('NFC'), question=q.normalize('NFC');
  if(!name)continue;
  if((' '+question+' ').includes(' '+name+' of '))return false;
  if(question.endsWith(' '+name)){
   const prefix=question.slice(0,-name.length-1);
   if(prefix.split(' ').length<=3&&!plain.has(prefix)&&!/\b(?:by|per|total|sum|average|mean|min|minimum|max|maximum|highest|lowest|largest|smallest|most|least|calculate|compare|show)$/.test(prefix))return false;
  }
 }
 if(/^(?:total|sum|average|mean|min|minimum|max|maximum|highest|lowest|largest|smallest|how many|number of|count|top|bottom)\b/.test(q))return false;
 if(/^which\s+.+?\s+(?:has|have|had)\s+(?:the\s+)?(?:highest|lowest|largest|smallest|most|least)\b/.test(q))return false;
 return true;
}
