#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
uniform sampler2D P;uniform vec2 S;uniform float D,N,NOW,R,PITCH,CELLS,PH,DOT,LIGHT,K,Z,MO;uniform vec2 FOCO;uniform vec3 BG,DIM,HI;out vec4 o;
float ph(int i){return texelFetch(P,ivec2(i&255,0),0).r*255.;}
float gr(float h,vec2 v){float a=floor(h+.5)/256.*6.2831853;return cos(a)*v.x+sin(a)*v.y;}
float noise(vec2 q){vec2 f=floor(q);ivec2 c=ivec2(f)&255;q-=f;vec2 u=q*q*q*(q*(q*6.-15.)+10.);
 int A=int(ph(c.x)+.5)+c.y,B=int(ph(c.x+1)+.5)+c.y;
 return mix(mix(gr(ph(A),q),gr(ph(B),q-vec2(1,0)),u.x),mix(gr(ph(A+1),q-vec2(0,1)),gr(ph(B+1),q-vec2(1)),u.x),u.y);}
float field(vec2 p){float a=PH*6.2831853,c=cos(a)*MO,q=sin(a)*MO;float x=p.x*K+Z,y=p.y*K*.58+Z;
 float w=noise(vec2(x*.8+q*.3+40.,y*.8-c*.3));
 float n=noise(vec2(x+w*.9+c*.32,y+w*.9+q*.42))+.32*noise(vec2(x*2.1-q*.4+9.,y*2.1+c*.4))+.1*noise(vec2(x*5.+c*.5,y*5.-q*.5));
 n=clamp((n+(LIGHT-.5)*1.1+.16)/.72,0.,1.);return n*n*(3.-2.*n);}
void main(){vec2 p=vec2(gl_FragCoord.x,S.y*D-gl_FragCoord.y)/D;float step_=(S.x-NOW)/(N-1.);
 float i=clamp(floor((p.x+(step_-NOW)*.5)/step_),0.,N-1.),l=i*step_;
 vec2 h=vec2(NOW,S.y)*.5,q=abs(p-vec2(l+h.x,h.y))-h+R;float sd=length(max(q,0.))+min(max(q.x,q.y),0.)-R;
 float inside=R<.5?1.:clamp(.5-sd*D,0.,1.);
 float gap=step_-NOW;if(gap<.02)inside=1.;
 float W=CELLS*PITCH,x0=l+(NOW-W)*.5,y0=(S.y-ceil(S.y/PITCH)*PITCH)*.5;
 vec2 c=(floor((p-vec2(x0,y0))/PITCH)+.5)*PITCH+vec2(x0,y0);
 float v=field(c);vec2 m=(c/S-vec2(.5,FOCO.x))/vec2(.46,.2);v*=1.-.72*FOCO.y*exp(-(m.x*m.x*m.x*m.x+m.y*m.y));
 vec3 col=mix(BG,DIM,.04+v*.3),dot_=v<.35?mix(BG,DIM,.62+v/.35*.38):mix(DIM,HI,(v-.35)/.65);
 float r=PITCH*(.19+.2*v)*DOT;col=mix(col,dot_,clamp(.5+(r-distance(p,c))*D,0.,1.));
 o=vec4(col*inside,1);}
