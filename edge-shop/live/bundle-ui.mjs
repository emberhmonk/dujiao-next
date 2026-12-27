import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {resolve,relative,extname} from 'node:path'
const root=resolve('.ui-build'),assets={}
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'}
function visit(dir){for(const file of readdirSync(dir,{withFileTypes:true})){const path=resolve(dir,file.name);if(file.isDirectory())visit(path);else{const type=types[extname(path)];if(type)assets['/'+relative(root,path)]={type,body:readFileSync(path,'utf8')}}}}
visit(root)
writeFileSync(resolve(root,'assets.mjs'),'export default '+JSON.stringify(assets)+'\n')
console.log('Bundled original UI components:',Object.keys(assets).length,'assets')
