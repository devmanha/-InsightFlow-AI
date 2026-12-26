import {readFileSync} from 'node:fs';
import {parseCSV,clean,planQuestion} from '../src/engine.js';
import {previewQuery,localDocAnswer} from '../src/query.ts';
const cases=JSON.parse(readFileSync(new URL('./offline_cases.json',import.meta.url),'utf8'));
function run(data,question){
 const plan=planQuestion(question,data,'Revenue','Region');
 return {plan,result:plan?previewQuery(plan,data,data.rows):null};
}
const dataset=clean(parseCSV(cases.csv));
console.log(JSON.stringify({
 dataset,
 questions:cases.questions.map(c=>run(dataset,c.question)),
 imports:cases.imports.map(c=>{const data=clean(parseCSV(c.csv));return {data,...run(data,'Total revenue')};}),
 document:localDocAnswer(cases.document.text,cases.document.question)
}));
