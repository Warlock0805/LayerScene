import {createHash, generateKeyPairSync, sign} from 'node:crypto';
import assert from 'node:assert/strict';
import {get} from 'node:http';

const issuer = 'https://auth.openai.com';
const resource = 'https://api.openai.com/v1';
const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';

export function controlledSubscription({planOnly = true, responses, models} = {}) {
 const {publicKey, privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
 const key = {...publicKey.export({format:'jwk'}), kid:'controlled-key', use:'sig', alg:'RS256'};
 const authorizations = [], calls = [];
 const options = {
  async openBrowser(url) { authorizations.push(new URL(url)); },
  async verifyPlanOnly() { return planOnly; },
  async fetchImpl(input, options = {}) {
   const url = String(input);
   calls.push(url);
   if (url === issuer + '/.well-known/openid-configuration') return Response.json({issuer, jwks_uri:issuer + '/jwks', revocation_endpoint:issuer + '/oauth/revoke'});
   if (url === issuer + '/jwks') return Response.json({keys:[key]});
   if (url === issuer + '/oauth/revoke') return new Response('');
   if (url === resource + '/models') return Response.json({models:models?.()??[{visibility:'list',slug:'test-model',display_name:'受控模型'},{visibility:'hidden',slug:'hidden-model',display_name:'隐藏模型'}]});
   if (url === resource + '/responses' && responses) return responses(input, options);
   if (url === issuer + '/api/accounts/oauth/token') {
    const body = new URLSearchParams(options.body);
    if (body.get('grant_type') === 'refresh_token') return Response.json({error:'invalid_grant'}, {status:400});
    const query = authorizations.at(-1).searchParams;
    assert.equal(body.get('redirect_uri'), query.get('redirect_uri'));
    assert.equal(body.get('resource'), resource);
    assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), query.get('code_challenge'));
    const iat = Math.floor(Date.now() / 1000);
    const part = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const code = body.get('code');
    const unsigned = part({alg:'RS256',kid:key.kid}) + '.' + part({iss:issuer,aud:body.get('client_id'),sub:code==='wrong-account'?'different-subject':'controlled-subject',email:'owner@example.test',iat,exp:iat+3600,nonce:code==='wrong-nonce'?'wrong':query.get('nonce')});
    return Response.json({access_token:'controlled-access',refresh_token:'controlled-refresh',id_token:unsigned+'.'+sign('RSA-SHA256',Buffer.from(unsigned),privateKey).toString('base64url'),token_type:'Bearer',expires_in:code==='expires'?1:3600,scope:code==='identity-only'?'openid profile email':scope});
   }
   throw new Error('Unexpected external URL: '+url);
  }
 };
 function callback({code='accepted', clientId='oaiapp_controlled', state, error} = {}) {
  const query = authorizations.at(-1).searchParams;
  const url = new URL(query.get('redirect_uri'));
  url.searchParams.set('state', state ?? query.get('state'));
  if (error) url.searchParams.set('error', error);
  else {
   url.searchParams.set('code', code);
   if (clientId) url.searchParams.set('client_id', clientId);
  }
  return new Promise((resolve,reject)=>{
   get(url,{headers:{'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document'}},response=>{
    const chunks=[];
    response.on('data',chunk=>chunks.push(chunk));
    response.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:response.statusCode})));
    response.on('error',reject);
   }).on('error',reject);
  });
 }
 return {options, authorizations, calls, callback};
}
