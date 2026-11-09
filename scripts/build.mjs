import {cp,mkdir,readFile} from 'node:fs/promises';
import H from '../public/core.js';
const data=JSON.parse(await readFile(new URL('../public/data/history.json',import.meta.url),'utf8'));
H.merge({format:'french-learning-hub',version:1,courses:[],words:[],grammar:[]},data);
await mkdir('dist',{recursive:true});await cp('public','dist',{recursive:true});
console.log(`Built PWA: ${data.courses.length} lessons, ${data.words.length} words, ${data.grammar.length} grammar topics`);
