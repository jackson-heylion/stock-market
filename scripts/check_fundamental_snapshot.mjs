import {readFileSync} from 'node:fs';
import {combineFundamentalSnapshots,compileWaveEvidence} from '../fundamental-evidence.js';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const snapshot=combineFundamentalSnapshots(read('data/fundamental-reviewed.json'),read('data/fundamental-notices.json'));
if(snapshot.errors.length)throw Error(snapshot.errors.join('；'));
if(!snapshot.records.some(r=>r.payload.metrics))throw Error('No reviewed actual report facts');
const evidence=compileWaveEvidence(snapshot,{},Date.now());
console.log(JSON.stringify({records:snapshot.records.length,issuers:Object.keys(evidence),sources:snapshot.sources}));
