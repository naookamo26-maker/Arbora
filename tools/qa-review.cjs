// Run the actual offline QA page in an isolated browser; return compact JSON + PNG files.
const fs = require('node:fs'), path = require('node:path'), {pathToFileURL}=require('node:url');
const {createHash}=require('node:crypto');
let chromium; try{({chromium}=require('playwright-core'));}catch(e){throw Error('Install QA dependency: npm install --no-save --package-lock=false playwright-core@1.56.1');}
const die=m=>{throw Error(m);};
const stable=o=>JSON.stringify(o,Object.keys(o??{}).sort());
function deadline(p,ms=240000){let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('QA operation timed out')),ms);})]).finally(()=>clearTimeout(timer));}
(async()=>{
  const [configFile,outDir,baselineFile]=process.argv.slice(2);
  if(!configFile||!outDir)die('Usage: node tools/qa-review.cjs config.json output-dir [baseline/report.json]');
  const config=JSON.parse(fs.readFileSync(configFile,'utf8'));
  if(!Array.isArray(config.cases)||!config.cases.length||config.cases.length>100)die('Provide 1–100 cases');
  const ids=new Set();
  for(const c of config.cases){
    if(typeof c.id!=='string'||!/^[-a-zA-Z0-9_]+$/.test(c.id)||ids.has(c.id))die('Invalid/duplicate case id');
    ids.add(c.id);
  }
  const baseline=baselineFile?JSON.parse(fs.readFileSync(baselineFile,'utf8')):null;
  const target=path.resolve(outDir);fs.mkdirSync(target,{recursive:true});
  const html=path.resolve(__dirname,'../dist/arbora-qa.html'),url=pathToFileURL(html).href;
  const build=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../dist/arbora-qa-build.json'),'utf8'));
  if(createHash('sha256').update(fs.readFileSync(html)).digest('hex')!==build.sha256)die('QA HTML does not match build metadata; rebuild');
  const channel=process.env.ARBORA_QA_BROWSER||'msedge';
  const browser=await chromium.launch({channel,headless:true,args:['--enable-unsafe-swiftshader']});
  const result={schema:1,build,channel,cases:[]};
  try{
    for(const c of config.cases){
      const ctx=await browser.newContext({viewport:{width:1100,height:900},deviceScaleFactor:1});
      const errors=[],requests=[]; const page=await ctx.newPage();
      page.setDefaultTimeout(240000);
      page.on('pageerror',e=>errors.push(e.message));
      await ctx.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort();});
      const start=Date.now();
      try{
        await page.goto(url);await page.waitForFunction(()=>[1,2].includes(window.arboraQA?.version));
        const data=await deadline(page.evaluate(c=>window.arboraQA.generate(c),c));
        const previousCase=baseline?.cases?.find(x=>x.id===c.id&&x.status==='ok');
        if(baseline && (!previousCase||previousCase.case.species!==data.case.species||previousCase.case.seed!==data.case.seed||previousCase.case.age!==data.case.age||stable(previousCase.case.params)!==stable(data.case.params)))die('Missing or mismatched baseline case: '+c.id);
        const views=[];
        for(const [i,v] of (c.views??config.views??[{view:'full'},{view:'root'},{view:'clay'}]).entries()){
          const previous=previousCase?.views?.[i];
          if(baseline && (!previous||previous.view!==v.view))die('Missing/mismatched baseline view: '+c.id+'/'+i);
          const shot=await deadline(page.evaluate(o=>window.arboraQA.capture(o),previous?{...v,pose:previous.pose,width:previous.width,height:previous.height}:v));
          const {png,...info}=shot;
          if(v.pixels!==undefined||v.meters!==undefined){
            const details=await deadline(page.evaluate(({id,pixels,meters})=>{
              const api=window.arboraQA;
              if(api.version!==2)throw Error('Rebuild QA v2 first');
              if(!Array.isArray(pixels)||pixels.length>64)throw Error('Expected at most 64 pixel pairs');
              const start=performance.now();
              const picks=pixels.map(p=>{
                if(!Array.isArray(p)||p.length!==2)throw Error('Expected [x,y]');
                return api.inspect(id,...p);
              });
              return {apiVersion:2,picks,pickMs:performance.now()-start,diagnostics:api.diagnose(meters)};
            },{id:shot.captureId,pixels:v.pixels??[],meters:v.meters??[]}));
            Object.assign(info,details);
          }const file=c.id+'-'+i+'-'+info.view+'.png';
          fs.writeFileSync(path.join(target,file),Buffer.from(png.split(',')[1],'base64'));
          views.push({...info,file});
        }
        const bad=data.metrics.wood.nonFinite||data.metrics.wood.invalidIndices||data.metrics.moss?.nonFinite||data.metrics.moss?.invalidIndices;
        const delta=previousCase?Object.fromEntries(['heightM','widthM','baseDiameterM','nodes','sprigs'].map(k=>[k,data.metrics[k]-previousCase.metrics[k]])):undefined;
        const parameterDiff=previousCase?.effectiveParams?Object.keys(data.effectiveParams).filter(k=>JSON.stringify(data.effectiveParams[k])!==JSON.stringify(previousCase.effectiveParams[k])):undefined;
        if(delta){delta.woodTriangles=data.metrics.wood.triangles-previousCase.metrics.wood.triangles;delta.mossTriangles=(data.metrics.moss?.triangles??0)-(previousCase.metrics.moss?.triangles??0);}
        result.cases.push({id:c.id,status:bad||errors.length||requests.length?'failed':'ok',...data,views,delta,parameterDiff,errors,requests,durationMs:Date.now()-start});
      }catch(e){result.cases.push({id:c.id,status:'failed',error:e.message,errors,requests});}
      finally{await ctx.close();fs.writeFileSync(path.join(target,'report.json'),JSON.stringify(result,null,2));}
      console.log(c.id,result.cases.at(-1).status);
    }
  }finally{await browser.close();}
  if(result.cases.some(c=>c.status!=='ok'))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
