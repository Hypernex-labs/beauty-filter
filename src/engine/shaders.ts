export const VS = `#version 300 es
in vec2 p;out vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`;

const HD = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D t;`;

export const FS_DOWN =
  HD +
  `uniform vec2 px;void main(){o=.25*(texture(t,uv+px*vec2(-1,-1))+texture(t,uv+px*vec2(1,-1))+texture(t,uv+px*vec2(-1,1))+texture(t,uv+px*vec2(1,1)));}`;

export const FS_GAUSS =
  HD +
  `uniform vec2 d;void main(){vec4 s=texture(t,uv)*.227027;
s+=(texture(t,uv+d)+texture(t,uv-d))*.1945946;s+=(texture(t,uv+2.*d)+texture(t,uv-2.*d))*.1216216;
s+=(texture(t,uv+3.*d)+texture(t,uv-3.*d))*.0540541;s+=(texture(t,uv+4.*d)+texture(t,uv-4.*d))*.0162162;o=s;}`;

export const FS_BIL =
  HD +
  `uniform vec2 d;uniform float sr;void main(){vec3 c0=texture(t,uv).rgb;vec3 s=c0;float ws=1.;
for(int i=1;i<=8;i++){float fi=float(i);float sw=exp(-fi*fi/32.);
vec3 a=texture(t,uv+d*fi).rgb;vec3 b=texture(t,uv-d*fi).rgb;vec3 da=a-c0,db=b-c0;
float wa=sw*exp(-dot(da,da)/(2.*sr*sr)),wb=sw*exp(-dot(db,db)/(2.*sr*sr));s+=a*wa+b*wb;ws+=wa+wb;}
o=vec4(s/ws,1.);}`;

export const FS_FIN = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;
uniform sampler2D tO,tB,tM,tL,tK;uniform vec3 uWB;uniform float uFO,uMode,uNoFace,uMean;
uniform float lA,lK,dy,mb,pk,sA,sT,bS,bR,bD,oA,oT,pA,pH,pE;
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 srgb(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float fl(float t){return t>.008856?pow(t,1./3.):7.787*t+16./116.;}
float fi(float t){float t3=t*t*t;return t3>.008856?t3:(t-16./116.)/7.787;}
vec3 lab(vec3 c){vec3 x=mat3(.4124564,.2126729,.0193339,.3575761,.7151522,.119192,.1804375,.072175,.9503041)*lin(c);
x/=vec3(.95047,1.,1.08883);float X=fl(x.x),Y=fl(x.y),Z=fl(x.z);return vec3(116.*Y-16.,500.*(X-Y),200.*(Y-Z));}
vec3 rgb(vec3 l){float fy=(l.x+16.)/116.;vec3 x=vec3(fi(fy+l.y/500.),fi(fy),fi(fy-l.z/200.))*vec3(.95047,1.,1.08883);
return srgb(mat3(3.2404542,-.969266,.0556434,-1.5371385,1.8760108,-.2040259,-.4985314,.041556,1.0572252)*x);}
float like(vec3 c){float cb=128.-43.03*c.r-84.47*c.g+127.5*c.b,cr=128.+127.5*c.r-106.77*c.g-20.73*c.b;
return smoothstep(70.,82.,cb)*(1.-smoothstep(127.,140.,cb))*smoothstep(128.,138.,cr)*(1.-smoothstep(172.,184.,cr))*smoothstep(.06,.16,luma(c));}
void main(){vec3 o0=texture(tO,uv).rgb;
 vec4 k=texture(tK,uv);vec3 b=texture(tB,uv).rgb,m=texture(tM,uv).rgb,lw=texture(tL,uv).rgb;
 float hasF=1.-uNoFace;float lk=like(o0);
 float skin=uNoFace>.5?lk:k.r*mix(1.,lk,.75);float sc=uNoFace>.5?lk:k.r*mix(1.,lk,.3);float face=uNoFace>.5?1.:k.a;
 vec3 c=o0;float L=luma(c),Lm=luma(m),Ll=luma(lw);
 float sp=smoothstep(.012,.05,Lm-L);
 float rd=smoothstep(.015,.07,(c.r-.5*(c.g+c.b))-(m.r-.5*(m.g+m.b)));
 float wbl=skin*clamp(bS*max(sp,rd*.85),0.,1.)*.9;
 c=mix(c,m,wbl);
 float de=k.b*bD*hasF;
 c*=1.+de*(clamp((Ll-L)/max(L,.05),0.,.5)+.05);
 L=luma(c);
 float ws=skin*oA*smoothstep(oT,oT+.12,L-Lm)*smoothstep(.5,.72,L);
 c*=mix(1.,(Lm+(L-Lm)*.3)/max(L,.01),ws);
 vec3 hf=clamp(o0-b,-.025,.025)*(1.-wbl);
 c=mix(c,b+(c-o0)+hf*sT,skin*sA);
 float nl=Ll<uMean?Ll+(uMean-Ll)*(1.-lK*.8)*.85:Ll-(Ll-uMean)*.35*(1.-lK);
 c*=mix(1.,clamp(nl/max(Ll,.02),.75,1.8),lA*face);
 c*=uWB;
 vec3 q=lab(clamp(c,0.,1.));
 float yd=dy*sc*.42*max(q.z-6.,0.);q.z-=yd;q.y+=yd*.3;
 q.y-=bR*sc*.45*max(q.y-10.,0.);
 q.y+=pk*sc*4.;q.z-=pk*sc*2.;
 float Lx=q.x/100.;q.x+=mb*sc*12.*Lx*(1.-Lx)*4.;
 vec3 ql=lab(clamp(lw*uWB,0.,1.));q.yz=mix(q.yz,ql.yz,de*.5);
 float lp=k.g*pA*hasF;
 if(lp>.001){vec2 ab=q.yz;float C=length(ab);vec2 tg=normalize(mix(vec2(1.,.12),vec2(1.,.6),pH));
  vec2 h=normalize(mix(C>1.?ab/C:tg,tg,.65));q.yz=mix(ab,h*max(C,30.)*1.12,lp);
  vec3 qm=lab(clamp(m*uWB,0.,1.));q.x=mix(q.x,qm.x,pE*.35*k.g*hasF);}
 c=mix(o0,rgb(q),uFO);
 if(uMode>.5){c=mix(c*.6,vec3(.15,.85,.45),skin*.5);c=mix(c,vec3(1.,.2,.6),k.g*.65*hasF);c=mix(c,vec3(.2,.5,1.),k.b*.65*hasF);}
 o=vec4(clamp(c,0.,1.),1.);}`;

export const FS_GLOB = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;
uniform sampler2D tA,tL,tK;uniform vec3 uWB;uniform float ex,md,cn,sh,hl,tp,ti,gy,sa,fd,shH,shA,hiH,hiA,pr,uNF;
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 lin(vec3 c){return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 srgb(vec3 c){c=max(c,0.);return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
float fl(float t){return t>.008856?pow(t,1./3.):7.787*t+16./116.;}
float fi(float t){float t3=t*t*t;return t3>.008856?t3:(t-16./116.)/7.787;}
vec3 lab(vec3 c){vec3 x=mat3(.4124564,.2126729,.0193339,.3575761,.7151522,.119192,.1804375,.072175,.9503041)*lin(c);
x/=vec3(.95047,1.,1.08883);float X=fl(x.x),Y=fl(x.y),Z=fl(x.z);return vec3(116.*Y-16.,500.*(X-Y),200.*(Y-Z));}
vec3 rgb(vec3 l){float fy=(l.x+16.)/116.;vec3 x=vec3(fi(fy+l.y/500.),fi(fy),fi(fy-l.z/200.))*vec3(.95047,1.,1.08883);
return srgb(mat3(3.2404542,-.969266,.0556434,-1.5371385,1.8760108,-.2040259,-.4985314,.041556,1.0572252)*x);}
vec3 hue(float h){return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1.,0.,1.);}
float like(vec3 c){float cb=128.-43.03*c.r-84.47*c.g+127.5*c.b,cr=128.+127.5*c.r-106.77*c.g-20.73*c.b;
return smoothstep(70.,82.,cb)*(1.-smoothstep(127.,140.,cb))*smoothstep(128.,138.,cr)*(1.-smoothstep(172.,184.,cr))*smoothstep(.06,.16,luma(c));}
void main(){vec3 c=texture(tA,uv).rgb;float Ll=luma(texture(tL,uv).rgb);
 c*=exp2(ex);
 c*=1.+sh*1.2*pow(1.-smoothstep(0.,.6,Ll),1.5);
 c*=1.-hl*.35*smoothstep(.5,1.,Ll);
 vec3 q=lab(clamp(c,0.,1.));
 float Lx=q.x/100.;q.x+=md*14.*Lx*(1.-Lx)*4.;
 q.x=(q.x-50.)*(1.+cn*.5)+50.;
 vec3 cT=clamp(rgb(q),0.,1.);
 c=cT*uWB;c*=vec3(1.+tp*.12,1.+tp*.01,1.-tp*.14);c*=vec3(1.+ti*.06,1.-ti*.08,1.+ti*.06);
 q=lab(clamp(c,0.,1.));
 float yd=gy*.4*max(q.z-4.,0.);q.z-=yd;q.y+=yd*.2;
 q.yz*=max(0.,1.+sa);
 c=clamp(rgb(q),0.,1.);
 float L=luma(c);
 vec3 hs=hue(shH),hh=hue(hiH);
 c+=(hs-luma(hs))*shA*.3*(1.-smoothstep(.05,.65,L));
 c+=(hh-luma(hh))*hiA*.18*smoothstep(.35,.95,L);
 float sk=uNF>.5?like(cT):max(texture(tK,uv).r,like(cT)*.6);
 c=mix(c,cT,clamp(pr*sk,0.,1.)*.9);
 c=c*(1.-fd*.16)+fd*.14;
 o=vec4(clamp(c,0.,1.),1.);}`;

export const FS_BRIGHT =
  HD +
  `uniform vec2 px;void main(){vec3 c=.25*(texture(t,uv+px*vec2(-1,-1)).rgb+texture(t,uv+px*vec2(1,-1)).rgb+texture(t,uv+px*vec2(-1,1)).rgb+texture(t,uv+px*vec2(1,1)).rgb);
 float l=dot(c,vec3(.299,.587,.114));o=vec4(c*smoothstep(.55,.95,l),1.);}`;

export const FS_FILM = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D tA,tH;uniform vec2 res;uniform float ha,vg,vr,gr,gs,uH;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
void main(){vec3 c=texture(tA,uv).rgb;
 if(uH>.5){vec3 h=texture(tH,uv).rgb*vec3(1.,.82,.7)*ha*1.6;c=1.-(1.-c)*(1.-clamp(h,0.,1.));}
 vec2 d=(uv-.5)*vec2(res.x/res.y,1.);float a=length(d)/length(vec2(res.x/res.y,1.)*.5);
 c*=1.-vg*.65*smoothstep(.25+.5*vr,1.15,a);
 float L=dot(c,vec3(.299,.587,.114)),n=vn(uv*res/gs)-.5;
 c+=n*gr*.16*(1.-abs(L-.5)*1.3);
 o=vec4(clamp(c,0.,1.),1.);}`;

export const FS_COMP = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;
uniform sampler2D tO,tF,tG;uniform float uSplit,uMaskV,uCopy,uBlend,uGO;
vec3 bl(vec3 b,vec3 t,float m){if(m<.5)return t;if(m<1.5)return 1.-(1.-b)*(1.-t);if(m<2.5)return (1.-2.*t)*b*b+2.*t*b;
 if(m<3.5)return mix(2.*b*t,1.-2.*(1.-b)*(1.-t),step(.5,b));if(m<4.5)return max(b,t);return b*t;}
void main(){vec3 o0=texture(tO,uv).rgb;
 if(uSplit>=0.){if(abs(uv.x-uSplit)<.0012){o=vec4(1);return;}if(uv.x<uSplit){o=vec4(o0,1);return;}}
 vec3 f=texture(tF,uv).rgb;if(uMaskV>.5){o=vec4(f,1);return;}
 vec3 t=texture(tG,uv).rgb;vec3 b=f;
 vec3 r=uCopy>.5?bl(b,t,uBlend):t;
 o=vec4(clamp(mix(b,r,uGO),0.,1.),1.);}`;

export const FS_PM = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D tA,tS;
void main(){float w=texture(tS,uv).g;o=vec4(texture(tA,uv).rgb*w,w);}`;

export const FS_DISC = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D t;uniform vec2 px;uniform float R,bk;
void main(){vec4 s=vec4(0);for(int i=0;i<48;i++){float r=sqrt((float(i)+.5)/48.)*R,a=float(i)*2.39996323;
 vec4 v=texture(t,uv+vec2(cos(a),sin(a))*r*px);vec3 c=v.rgb/max(v.a,.004);float l=dot(c,vec3(.299,.587,.114));
 float hw=1.+bk*8.*smoothstep(.62,.95,l);c*=1.+bk*.5*smoothstep(.75,1.,l);s+=vec4(c*v.a*hw,v.a*hw);}
 o=vec4(s.rgb/max(s.a,1e-4),clamp(s.a/48.,0.,1.));}`;

export const FS_DOF = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D tF,tS,tSh,tB1,tB2;uniform float sh,grad;
void main(){vec3 f=texture(tF,uv).rgb;vec4 sg=texture(tS,uv);vec3 sm=texture(tSh,uv).rgb;
 vec3 sc=sh>=0.?f+(f-sm)*sh*.8:mix(f,sm,-sh*.8);
 vec4 b1=texture(tB1,uv),b2=texture(tB2,uv);
 vec3 c1=mix(f,b1.rgb,smoothstep(0.,.12,b1.a)),c2=mix(c1,b2.rgb,smoothstep(0.,.12,b2.a));
 float amt=1.-grad*smoothstep(0.,1.,sg.b*1.6);
 vec3 bg=amt<.5?mix(f,c1,amt*2.):mix(c1,c2,amt*2.-1.);
 o=vec4(clamp(mix(bg,sc,sg.r),0.,1.),1.);}`;

export const FS_WARP = HD + `uniform sampler2D tD;void main(){o=texture(t,uv+texture(tD,uv).rg);}`;