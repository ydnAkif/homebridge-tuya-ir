const test = require('node:test');
const assert = require('node:assert/strict');
const {DeviceConfigurationHelper} = require('../dist/lib/api/DeviceConfigurationHelper');
const {APIInvocationHelper} = require('../dist/lib/api/APIInvocationHelper');
const {TuyaIRPlatform} = require('../dist/platform');
const {GenericAccessory} = require('../dist/lib/accessories/GenericAccessory');
const originalInvoke = APIInvocationHelper.invokeTuyaIrApi;
const log = {info(){},debug(){},warn(){},error(){}};
const config = {apiHost:'https://fixture.invalid',autoFetchRemotesFromServer:true,configuredRemotes:[{}]};
function helper(responses) {
  const h = DeviceConfigurationHelper.Instance(config,log);
  APIInvocationHelper.invokeTuyaIrApi = (_log,_config,_url,_method,_body,cb) => cb(responses.shift());
  return h;
}
test('failed remote list rejects without falling back to an id-less config', async () => {
  await assert.rejects(helper([{success:false}]).fetchDevices('fixture'), /incomplete/);
});
test('empty successful list completes; failed detail rejects the whole list', async () => {
  assert.deepEqual(await helper([{success:true,result:[]}]).fetchDevices('fixture'), []);
  await assert.rejects(helper([{success:true,result:[{remote_id:'one'}]},{success:false}]).fetchDevices('fixture'), /unavailable/);
});
test('valid remote retains its exact id and empty or malformed ids are rejected', async () => {
  const h=helper([{success:true,result:[{remote_id:'one'}]},{success:true,result:{id:'one',name:'TV'}}]);
  assert.equal((await h.fetchDevices('fixture'))[0].id,'one');
  await assert.rejects(helper([{success:true,result:[{}]}]).fetchDevices('fixture'), /valid id/);
});
test('incomplete discovery and missing device ids cannot unregister cached accessories', () => {
  let removed=0, generated=0;
  const p=Object.assign(Object.create(TuyaIRPlatform.prototype), {log,config:{smartIR:[{deviceId:'fixture'}]},accessories:[{UUID:'existing'}],foundAccessories:[],discoveryComplete:true,api:{hap:{uuid:{generate(){generated++;throw Error('must not reach');}}},unregisterPlatformAccessories(){removed++;}}});
  p.discover({startDiscovery(_i,cb){cb([{}],0,false);}},0,1);
  assert.equal(removed,0);assert.equal(generated,0);
});
test('failed generic IR write rejects and preserves its last acknowledged state', async () => {
  class Offline extends Error {}
  const a=Object.assign(Object.create(GenericAccessory.prototype),{switchStates:{On:0},powerCommand:1,platform:{api:{hap:{HapStatusError:Offline,HAPStatus:{SERVICE_COMMUNICATION_FAILURE:-70402}}}},sendCommand(_c,cb){cb({success:false});}});
  await assert.rejects(a.setOn(true),Offline);assert.equal(a.getOn(),0);
});

test('API deadline completes once even when a late transport error follows', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const https=require('https'),{EventEmitter}=require('events');
  const {LoginHelper}=require('../dist/lib/api/LoginHelper');
  const oldRequest=https.request;let calls=0;
  LoginHelper.Instance({...config,tuyaAPIClientId:'fixture',tuyaAPISecret:'fixture'},log).accessToken='fixture';
  const req=new EventEmitter();req.write=()=>{};req.end=()=>{};req.destroy=()=>req.emit('error',Error('late fixture timeout'));
  https.request=()=>req;
  try {
    originalInvoke.call(APIInvocationHelper,log,{...config,tuyaAPIClientId:'fixture',tuyaAPISecret:'fixture'},'https://fixture.invalid/api','GET',{},body=>{calls++;assert.equal(body.success,false);});
    t.mock.timers.tick(10000);assert.equal(calls,1);
    req.emit('error',Error('another late error'));assert.equal(calls,1);
  }finally{https.request=oldRequest;APIInvocationHelper.invokeTuyaIrApi=originalInvoke;}
});
