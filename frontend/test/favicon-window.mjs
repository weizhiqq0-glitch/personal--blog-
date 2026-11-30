import {ambienceFixture} from '../scripts/ambience-fixture.mjs';import {writeFile,access} from 'node:fs/promises';import {join} from 'node:path';
const out=process.env.MOWU_UNIFIED_EVIDENCE;if(!out)throw Error('Evidence directory required');
const f=await ambienceFixture({headless:false});try{const s=await f.open({theme:'light'});try{
 for(const theme of ['light','dark']){await s.page.getByLabel('主题模式',{exact:true}).selectOption(theme);await s.page.waitForTimeout(500);await writeFile(join(out,'favicon-window-state.json'),JSON.stringify({theme,title:await s.page.title(),url:s.page.url()}));console.log('Ready '+theme);let captured=false;for(let i=0;i<150;i++){try{await access(join(out,'favicon-'+theme+'-captured'));captured=true;break;}catch{}await new Promise(r=>setTimeout(r,800));}if(!captured)throw Error('Native tab capture timeout');}
}finally{await s.context.close();}}finally{await f.close();}
