// Cases for the staff directory. "final" cases apply after the users transition line is closed.
const base='/databases/(default)/documents';
function scenario(name,expectation,{uid='test-uid',linked=true,active=true,role='intern',method='get',path,data={},existing={name:'Test',role:'intern'}}={}){
  return {name,testCase:{expectation,request:{auth:uid?{uid}:null,path:`${base}/${path}`,method,resource:{data}},resource:{data:existing},functionMocks:[
    {function:'exists',args:[{exactValue:`${base}/googleUserProfiles/${uid}`}],result:{value:linked}},
    {function:'get',args:[{exactValue:`${base}/googleUserProfiles/${uid}`}],result:{value:{data:{userId:'employee',role,isActive:active,permissions:{}}}}},
  ]}};
}
exports.always=[
 scenario('signed-out visitor can list login profiles','ALLOW',{uid:null,method:'list',path:'loginProfiles/employee'}),
 scenario('nobody can write login profiles from the browser','DENY',{role:'boss',method:'update',path:'loginProfiles/employee',data:{name:'x'}}),
 scenario('own binding state is readable before approval','ALLOW',{linked:false,path:'googleUserProfiles/test-uid'}),
 scenario('another binding state is not readable','DENY',{role:'boss',path:'googleUserProfiles/someone-else'}),
 scenario('binding states cannot be listed','DENY',{role:'boss',method:'list',path:'googleUserProfiles/test-uid'}),
 scenario('signed-out visitor cannot read binding state','DENY',{uid:null,path:'googleUserProfiles/test-uid'}),
 scenario('own binding state cannot be written','DENY',{role:'boss',method:'update',path:'googleUserProfiles/test-uid',data:{role:'boss'}}),
];
const read=(name,expectation,options)=>['get','list'].map(method=>scenario(`${name} (${method})`,expectation,{...options,method,path:'users/other'}));
exports.final=[
 ...read('signed-out visitor cannot read staff','DENY',{uid:null}),
 ...read('unlinked Google account cannot read staff','DENY',{linked:false}),
 ...read('disabled account cannot read staff','DENY',{active:false}),
 ...['boss','supervisor','intern','trainee'].flatMap(role=>read(`active ${role} can read staff`,'ALLOW',{role})),
];
exports.transition=read('older login pages can still read staff during the transition','ALLOW',{uid:null});
