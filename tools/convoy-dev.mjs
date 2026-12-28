import { localDB } from './local-db.mjs';
import worker from '../worker/index.js';
export default function convoyDev() {
  return {
    name:'convoy-dev',
    configureServer(server) {
      const DB = localDB();
      server.middlewares.use('/api/convoy', async (req,res) => {
        const request = new Request('http://localhost/api/convoy',{
          method:req.method, headers:req.headers,
          ...(!['GET','HEAD'].includes(req.method) ? {body:req,duplex:'half'} : {})
        });
        const response = await worker.fetch(request,{DB});
        res.writeHead(response.status,Object.fromEntries(response.headers));
        res.end(await response.text());
      });
    }
  };
}
