/* Rendering helpers for the Berman Library tour. The floor coordinates are the
   source model's. A separate footprint is used only for shading and framing. */
(function(T) {
'use strict';
const V=T.Vector3, box=new T.Box3();
const roots = {}, frames = {}, plan = {};
function bounds(o){
 const g=o.geometry;
 if(!g.boundingBox)g.computeBoundingBox();
 return box.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
}
function canvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c;
}
// Two low-cost separable passes. Each mask is computed once, never per frame.
function blur(data,w,h,r){
 const tmp=new Uint8ClampedArray(w*h);
 function pass(a,b,n,m,step,stride){
  for(let j=0;j<m;j++){
   let offset=j*stride,sum=0;
   for(let t=0;t<r;t++)sum+=a[offset+t*step];
   for(let i=0;i<n;i++){
    if(i+r<n)sum+=a[offset+(i+r)*step];
    if(i>r)sum-=a[offset+(i-r-1)*step];
    b[offset+i*step]=sum/(2*r+1);
   }
  }
 }
 for(let k=0;k<2;k++){pass(data,tmp,w,h,1,w);pass(tmp,data,h,w,1,h)}
 return data;
}
function maskImage(g){
 const a=g.getImageData(0,0,g.canvas.width,g.canvas.height).data,u=new Uint8ClampedArray(a.length/4);
 for(let i=0;i<u.length;i++)u[i]=a[i*4+3];
 return u;
}
function shade(f,root,b,slabs,items){
 const border=2.6,x0=b[0]-border,z0=b[2]-border,dx=b[1]-b[0]+2*border,dz=b[3]-b[2]+2*border;
 const W=1024,H=1024,S=W/dx,Z=H/dz;
 const c=canvas(W,H),g=c.getContext('2d',{willReadFrequently:true});
 g.setTransform(S,0,0,Z,-S*x0,-Z*z0);
 function stamp(r,pad,op) {
  g.globalAlpha=op;g.fillRect(r.x-pad,r.z-pad,r.w+2*pad,r.d+2*pad);
 }
 for(const r of items){
  if(r.floor){
   const path=r.o.userData.footprint;
   if(path){
    g.globalAlpha=1;g.beginPath();
    for(const p of path){const v=new V(p.x,p.y,0).applyMatrix4(r.o.matrixWorld);g.lineTo(v.x,v.z)}
    g.closePath();g.fill();
   }else if(r.o.geometry.type!=='ShapeGeometry')stamp(r,.03,1);
   continue;
  }
  if(r.wall)stamp(r,0,1);
 }
 // A translucent soft silhouette gives the floating storeys a sense of depth.
 const soft=maskImage(g),tight=soft.slice();
 blur(soft,W,H,Math.ceil(S*.52));blur(tight,W,H,Math.ceil(S*.145));
 const out=g.createImageData(W,H),d=out.data;
 for(let i=0,j=0;i<soft.length;i++,j+=4){
  d[j]=16;d[j+1]=43;d[j+2]=58;d[j+3]=soft[i]*.26+tight[i]*.16;
 }
 g.putImageData(out,0,0);
 const tex=new T.CanvasTexture(c);
 const sh=new T.Mesh(new T.PlaneGeometry(dx,dz),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));
 sh.rotation.x=-Math.PI/2;sh.position.set(x0+dx/2+.10,-.43,z0+dz/2+.18);
 sh.renderOrder=-20;sh.userData.shadow=true;root.add(sh);root.userData.groundShadow=sh;
 const a=canvas(W,H),ctx=a.getContext('2d',{willReadFrequently:true});
 ctx.setTransform(S,0,0,Z,-S*x0,-Z*z0);
 for(const r of items){
  if(r.floor||r.y>.12||r.top<.13||r.top-r.y<.08||r.w*r.d>28)continue;
  ctx.globalAlpha=r.wall?.84:.83;
  ctx.fillRect(r.x-.028,r.z-.028,r.w+.056,r.d+.056);
 }
 const con=maskImage(ctx),diff=con.slice();
 blur(con,W,H,Math.max(1,Math.round(S*.09)));
 ctx.clearRect(x0,z0,dx,dz);
 for(const r of items){
  if(r.floor||r.y>1.16||r.top<.24||r.w*r.d>25)continue;
  ctx.globalAlpha=r.wall?.82:r.y<.1?.64:.37;
  const bias=Math.min(r.top,2.2)*.062;
  ctx.fillRect(r.x-bias*.1,r.z-.026,r.w+bias+.06,r.d+bias+.05);
 }
 const pool=blur(maskImage(ctx),W,H,Math.round(S*.24));
 for(let i=0,j=0;i<pool.length;i++,j+=4){
  let v=255-Math.min(169,.43*con[i]+.45*pool[i]+.05*diff[i]);
  d[j]=d[j+1]=d[j+2]=v;d[j+3]=255;
 }
 ctx.putImageData(out,0,0);
 const light=new T.CanvasTexture(a),pt=new V(),mats=new Map();
 for(const o of slabs){
  if(!o.material?.isMeshStandardMaterial&&!o.material?.isMeshBasicMaterial)continue;
  if(!mats.has(o.material)){let m=o.material.clone();m.aoMap=light;m.aoMapIntensity=.96;mats.set(o.material,m)}
  o.material=mats.get(o.material);
  const geo=o.geometry=o.geometry.clone(),pos=geo.attributes.position,uv=new Float32Array(2*pos.count);
  for(let i=0;i<pos.count;i++){pt.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld);uv[2*i]=(pt.x-x0)/dx;uv[2*i+1]=1-(pt.z-z0)/dz;}
  geo.setAttribute('uv2',new T.BufferAttribute(uv,2));
 }
}
// Only fixed parts are combined. Doors, the cab, displays, outdoor traffic,
// ceiling layers, glass, interactive overlays and texture panels stay separate.
function batch(root,groups){
 for(const list of groups.values()){
  if(list.length<4)continue;
  const ix=[],pos=[],norm=[],uv=[];
  for(const o of list){
   const g=o.geometry.clone();g.applyMatrix4(o.matrixWorld);
   const start=pos.length/3,attrs=g.attributes;
   for(let i=0;i<attrs.position.count*3;i++){pos.push(attrs.position.array[i]);norm.push(attrs.normal.array[i]);}
   for(const n of attrs.uv.array)uv.push(n);
   for(let j=0;j<g.index.count;j++)ix.push(start+g.index.array[j]);
   o.visible=false;g.dispose();
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(norm,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(ix);
  const m=new T.Mesh(g,list[0].material);m.userData.batch=true;root.add(m);
 }
}
function prepare(f,root,b,flat){
 roots[f]=root;root.updateMatrixWorld(true);
 const items=[],slabs=[],points=[],groups=new Map();
 function visit(o,moving){
  if(o!==root&&(!o.visible||o.userData.ceiling))return;
  moving=moving||o.userData.moving;
  if(o.isMesh&&o.geometry&&o.material&&!Array.isArray(o.material)){
   let bb=bounds(o),v=bb.min,a=bb.max,w=a.x-v.x,h=a.y-v.y,d=a.z-v.z,m=o.material;
   if(w>0&&d>0&&v.x>b[0]-3&&a.x<b[1]+3&&v.z>b[2]-3&&a.z<b[3]+3&&v.y<8){
    const floor=h<.55 && a.y<=.10 && a.y>=-.06 && w*d>.54;
    const wall=!!m.isWall||h>=2.15&&Math.min(w,d)<.33&&Math.max(w,d)>.45&&v.y<.25;
    if(floor)slabs.push(o);
    if((floor||wall||v.y<1.5||f===7)&&v.y>=-1){
     items.push({o,x:v.x,z:v.z,w,d,y:v.y,top:a.y,wall,floor,color:m.color?'#'+m.color.getHexString():'#b2bcbc'});
    }
    if((floor||wall||h>=.45&&v.y<1.2||f===7)&&!moving&&a.y<11){
     for(let x of [v.x,a.x])for(let z of [v.z,a.z]){
      points.push(new V(x,v.y,z));if(h>.4)points.push(new V(x,a.y,z));
     }
    }
    if(!moving&&!flat&&f!==7&&!m.isWall&&!m.transparent&&!floor&&!m.map&&!m.vertexColors&&o.renderOrder===0&&o.geometry.index&&o.geometry.attributes.normal&&o.geometry.attributes.uv&&o.geometry.attributes.position.count<450&&w<6&&d<6&&o.children.length===0&&o.scale.x>0&&o.scale.y>0&&o.scale.z>0){
     const k=m.id+'_'+Math.floor(v.x/10)+'_'+Math.floor(v.z/10);
     if(!groups.has(k))groups.set(k,[]);groups.get(k).push(o);
    }
   }
  }
  for(const child of o.children)visit(child,moving);
 }
 visit(root,false);
 frames[f]=points;
 if(flat)plan[f]=items.sort((a,b)=>a.top-b.top);
 else if(f!==7){shade(f,root,b,slabs,items);batch(root,groups);}
}
// Fit the projected geometry, taking account of the controls at top and bottom.
function fit(f,b,stage,controls,flat){
 const W=stage.clientWidth,H=stage.clientHeight,A=W/H,small=W<650;
 let tilt=flat?.001:(f===7?.36:f===4?.51:f===5?.55:f===3?.57:.66);
 let az=flat?0:(f===7?0:f===5||f===3?(A>1.12?-1.24:-.22):f===4?-.12:f===2?.16:.20);
 const up=new V(0,1,0),back=new V(Math.sin(az)*Math.sin(tilt),Math.cos(tilt),Math.cos(az)*Math.sin(tilt)),
 right=new V().crossVectors(up,back).normalize(),vert=new V().crossVectors(back,right),
 center=new V((b[0]+b[1])/2,1.35,(b[2]+b[3])/2);
 const t=Math.tan(Math.PI/8),padX=1-(small?25:65)/W,top=small?58:86,bot=small?58:82,padY=Math.max(.48,1-(top+bot)/H);
 let coords=(frames[f]||[]).map(v=>[v.dot(right),v.dot(vert),v.dot(back)]);
 if(!coords.length)return null;
 const cz=center.dot(back);
 let cx=center.dot(right),cy=center.dot(vert),dist=0;
 for(let j=0;j<4;j++){
  let x0=1e5,x1=-1e5,y0=1e5,y1=-1e5;
  dist=0;
  for(const [x,y,z] of coords)dist=Math.max(dist,z-cz+Math.max(Math.abs(x-cx)/(t*A*padX),Math.abs(y-cy)/(t*padY)));
  for(const [x,y,z] of coords){
   const scale=dist/(dist+cz-z),u=(x-cx)*scale,v=(y-cy)*scale;
   x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v);
  }
  cx+=(x0+x1)/2;cy+=(y0+y1)/2;
 }
 const look=right.clone().multiplyScalar(cx).addScaledVector(vert,cy).addScaledVector(back,cz);
 // Keep the orbit pivot at desk height even when fitting an asymmetric outline.
 if(!flat){const dz=(1.1-look.y)/back.y;look.addScaledVector(back,dz);dist-=dz;}
 controls.maxDistance=Math.max(95,dist*1.8);
 return {pos:look.clone().addScaledVector(back,dist),look};
}
function fallback(cv,getFloor){
 const ctx=cv.getContext('2d'),point=new V();let ratio=1;
 return {setPixelRatio(v){ratio=v},setSize(w,h){cv.width=w*ratio;cv.height=h*ratio},
 render(scene,cam){
  const w=cv.width,h=cv.height,f=getFloor();cam.updateMatrixWorld();scene.updateMatrixWorld();
  ctx.clearRect(0,0,w,h);
  function at(x,y,z){point.set(x,y,z).project(cam);return [(point.x+1)*w/2,(1-point.y)*h/2]}
  for(const r of plan[f]||[]){
   if(r.o.material.opacity<.1||!r.o.visible||r.o.userData.shadow)continue;
   let [x,y]=at(r.x,.05,r.z),[x1,y1]=at(r.x+r.w,.05,r.z+r.d);
   ctx.fillStyle=r.wall?'#406074':r.floor?'#fdfaf3':r.color;
   ctx.globalAlpha=r.wall||r.floor?1:.72;
   if(r.o.userData.footprint){
    ctx.beginPath();
    for(const p of r.o.userData.footprint){
     const v=new V(p.x,p.y,0).applyMatrix4(r.o.matrixWorld);ctx.lineTo(...at(v.x,.05,v.z));
    }
    ctx.closePath();ctx.fill();
   }else ctx.fillRect(x,y,x1-x,y1-y);
  }
  ctx.globalAlpha=1;
  let route=window.__route;
  if(route?.active()){
   let l=route.legs().find(a=>a.f===f);if(!l)return;
   ctx.beginPath();for(let [x,z] of l.pts)ctx.lineTo(...at(x,.15,z));
   ctx.strokeStyle='#df7a10';ctx.lineWidth=5*ratio;ctx.stroke();
  }
 }};
}
window.MapModel={prepare,fit,fallback,roots};
})(window.THREE);
