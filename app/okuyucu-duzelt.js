// STEP okuyucunun (occt-wasm) baglayicisi calisirken metinden fonksiyon uretir; bu, sitenin guvenlik politikasinda yasaktir.
// Ayni isi yapan hazir fonksiyonlarla degistirilir. Kutuphane degisir de yerler bulunamazsa derleme durur.
const JS = `var nArg=argTypes.length-2,m=isClassMethodFunc;return function(humanName,throwBindingError,invoker,fn,runDestructors,fromRetWire,toClassParamWire,...rest){var toArg=rest.slice(0,nArg),dtor=rest.slice(nArg);return function(...a){var d=needsDestructorStack?[]:null,w=[];if(m)w.push(toClassParamWire(d,this));for(var i=0;i<nArg;++i)w.push(toArg[i](d,a[i]));var rv=invoker(fn,...w);if(d)runDestructors(d);else{var k=0;for(var i=m?1:2;i<argTypes.length;++i)if(argTypes[i].destructorFunction!==null)dtor[k++](w[m?i-1:i-2])}if(returns)return fromRetWire(rv)}}}`;
const VAL = `var invokerFunction=function(handle,methodName,destructorsRef,args){var a=argFromPtr.map((f,i)=>f(args+i*GenericWireTypeSize)),v;switch(kind){case 0:v=Emval.toValue(handle)(...a);break;case 2:v=new(Emval.toValue(handle))(...a);break;case 3:v=a[a.length-1];break;case 1:v=Emval.toValue(handle)[getStringOrSymbol(methodName)](...a);break}if(!retType.isVoid)return emval_returnValue(toReturnWire,destructorsRef,v)};`;
export function okuyucuDuzelt(kod) {
  const degis = (bas, son, yeni) => { const i = kod.indexOf(bas), j = kod.indexOf(son, i); if (i < 0 || j < 0) throw new Error(`STEP okuyucu degismis: ${bas.slice(0, 40)}`); kod = kod.slice(0, i) + yeni + kod.slice(j + son.length); };
  degis('var argCount=argTypes.length-2;var argsList=[];', 'return new Function(args1,invokerFnBody)}', JS);
  degis('var captures={toValue:Emval.toValue}', '(...Object.values(captures));', VAL);
  if (/new Function\(|\beval\(/.test(kod)) throw new Error('STEP okuyucuda metinden kod ureten bolum kaldi');
  return kod.replace(/new URL\("occt-wasm\.wasm",\s*import\.meta\.url\)\.href/g, '"occt-wasm.wasm"');
}
// IGES/BREP okuyucu (occt-import-js) icin ayni islem
const JS2 = `var invokerFn=function(...a){var d=needsDestructorStack?[]:null,w=[];if(isClassMethodFunc)w.push(argTypes[1].toWireType(d,this));for(var i=0;i<argCount-2;++i)w.push(argTypes[i+2].toWireType(d,a[i]));var rv=cppInvokerFunc(cppTargetFunc,...w);if(d)runDestructors(d);else for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i)if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(w[isClassMethodFunc?i-1:i-2]);if(returns)return argTypes[0].fromWireType(rv)};`;
const VAL2 = `var invokerFunction=(obj,func,destructorsRef,args)=>{var o=0,a=types.map(t=>{var v=t.readValueFromPointer(args+o);o+=t.argPackAdvance;return v}),rv=kind===1?new func(...a):kind===0?func.call(obj,...a):func.call(...a);if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};`;
export function igesDuzelt(kod) {
  const degis = (bas, son, yeni) => { const i = kod.indexOf(bas), j = kod.indexOf(son, i); if (i < 0 || j < 0) throw new Error(`IGES okuyucu degismis: ${bas.slice(0, 40)}`); kod = kod.slice(0, i) + yeni + kod.slice(j + son.length); };
  degis('let[args,invokerFnBody]=createJsInvoker(', 'newFunc(Function,args)(...closureArgs);', JS2);
  degis('var functionBody=`return function (obj, func', 'newFunc(Function,params)(...args);', VAL2);
  if (/new Function\(|\beval\(|newFunc\(Function/.test(kod)) throw new Error('IGES okuyucuda metinden kod ureten bolum kaldi');
  return kod;
}
