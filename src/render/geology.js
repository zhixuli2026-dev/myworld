// Face coordinates extend across neighbouring blocks. Three overlapping
// patches share the same UV derivatives, so changing patch never changes mip.
export const geology = /* glsl */ `
  vec2 rockShift(vec2 cell) {
    return textureLod(noiseMap,(cell+.5)/256.,0.).ba;
  }
  void outcrop(vec3 coord, float dist, vec2 look, out vec4 paint, out vec4 bump) {
    vec2 p=coord.xy;
    vec2 dx=dFdx(p),dy=dFdy(p);
    vec2 skew=vec2(p.x-.57735*p.y,1.1547*p.y)*1.73;
    vec2 origin=floor(skew), f=fract(skew);
    float top=step(1.,f.x+f.y);
    vec2 sides=mix(f,1.-f,top);
    vec3 w=vec3(1.-sides.x-sides.y,sides);
    w*=w;
    w/=max(.001,dot(w,vec3(1.)));
    vec2 a=p+rockShift(origin+top);
    vec2 b=p+rockShift(origin+vec2(1.-top,top));
    vec2 c=p+rockShift(origin+vec2(top,1.-top));
    float layer=coord.z;
    vec4 h1=textureGrad(relief,vec3(a,layer),dx,dy);
    vec4 h2=textureGrad(relief,vec3(b,layer),dx,dy);
    vec4 h3=textureGrad(relief,vec3(c,layer),dx,dy);
    // Give raised ridges priority where two textures overlap.
    w*=exp2(vec3(h1.a,h2.a,h3.a)*3.4);
    w/=dot(w,vec3(1.));
    bump=h1*w.x+h2*w.y+h3*w.z;
    vec2 parallax=look*(bump.w-.46)*.029*(1.-smoothstep(4.,14.,dist));
    paint=textureGrad(albedo,vec3(a+parallax,layer),dx,dy)*w.x
        + textureGrad(albedo,vec3(b+parallax,layer),dx,dy)*w.y
        + textureGrad(albedo,vec3(c+parallax,layer),dx,dy)*w.z;
    if(dist<9.){
      vec2 grain=(p+parallax)*6.3;
      vec4 fine=textureGrad(relief,vec3(grain,layer),dx*6.3,dy*6.3);
      float close=1.-smoothstep(2.,9.,dist);
      bump.xy+=(fine.xy-.5)*close*.52;
      paint.rgb*=1.+(fine.a-bump.a)*.72*close;
    }
    bump.xy=.5+(bump.xy-.5)*(1.34-.37*smoothstep(6.,34.,dist));
  }
`;
