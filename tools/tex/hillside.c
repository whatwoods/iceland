// 在两向循环的倾斜坡面上反复冲刷和崩落，得到冲沟、岩阶和坡积。
// gcc -O3 -march=native hillside.c -o hillside -lm; ./hillside strata|gully out.f32
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define N 512
#define I(x,y) ((((y)&(N-1))*N)+((x)&(N-1)))
static float h[N*N],g[N*N],A[N*N],B[N*N],hard[N*N],warp[N*N],rain[N*N],firm[N*N];
static int rec[N*N];
static unsigned s=7771;
static float rnd(void){s^=s<<13;s^=s>>17;s^=s<<5;return (s>>8)/16777216.f;}
static float lat[64][64];
static float noise(float x,float y,int p){
  int a=(int)floorf(x),b=(int)floorf(y);float u=x-a,v=y-b;u=u*u*(3-2*u);v=v*v*(3-2*v);
#define L(i,j) lat[((j)%p+p)%p][((i)%p+p)%p]
  return (L(a,b)*(1-u)+L(a+1,b)*u)*(1-v)+(L(a,b+1)*(1-u)+L(a+1,b+1)*u)*v;
}
static float fbm(int x,int y,int p,int o){float f=0,a=.5;for(int k=0;k<o;k++,p*=2,a*=.5)f+=a*(noise((float)x*p/N,(float)y*p/N,p)-.5f);return f;}
int main(int c,char**v){
  int strata=v[1][0]=='s';
  const float dx=2,S=strata?1.05f:.62f,span=S*dx*N;
  for(int j=0;j<64;j++)for(int i=0;i<64;i++)lat[j][i]=rnd();
  // 岩层：硬盖层和软层交替，厚薄不一。
  static float bed[2048];
  if(strata){
    int k=0;
    while(k<2048){
      int soft=70+(int)(150*rnd()*rnd()+50*rnd()),cap=26+(int)(110*rnd()*rnd());
      if(k+soft+cap>2048-60)soft=2048-cap-k;
      for(int i=0;i<soft&&k<2048;i++)bed[k++]=rnd()<.03?.5f:0;
      float q=.65f+.35f*rnd();
      for(int i=0;i<cap&&k<2048;i++)bed[k++]=q;
    }
  }
  for(int y=0;y<N;y++)for(int x=0;x<N;x++){
    int i=I(x,y);h[i]=(strata?40:75)*fbm(x,y,3,6)+rnd()*.4f;A[i]=1;warp[i]=13*fbm(x,y+77,2,5);
    float r=.5f+1.9f*fbm(x+131,y+29,5,4);r=r<0?0:r;rain[i]=.10f+3.2f*r*r;
    float q=.60f+4.2f*fbm(x+61,y*3+211,5,5);firm[i]=q<0?0:q>1?1:q;
  }
  int steps=strata?1500:1100;
  for(int t=0;t<steps;t++){
    float cool=t>steps*4/5?.35f:1;
    for(int i=0;i<N*N;i++)B[i]=rain[i];
    #pragma omp parallel for
    for(int y=0;y<N;y++)for(int x=0;x<N;x++){
      int i=I(x,y);
      float H=h[i]+S*dx*y+warp[i];
      if(strata){float q=H/span;q-=floorf(q);hard[i]=bed[(int)(q*2047.9f)]*firm[i];}
    }
    for(int y=0;y<N;y++)for(int x=0;x<N;x++){
      int i=I(x,y),best=-1;float top=0;
      for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){
        if(!j&&!k)continue;
        float d=(j&&k)?1.4142f:1;
        float sl=(h[i]-h[I(x+k,y+j)]-j*S*dx)/(d*dx);
        if(sl<=0)continue;
        float w=sl*(.55f+.9f*rnd());
        if(w>top){top=w;best=I(x+k,y+j);g[i]=sl;}
      }
      rec[i]=best;if(best>=0)B[best]+=A[i]*(strata?.982f:.990f);else g[i]=0;
    }
    memcpy(A,B,sizeof A);
    double mean=0;
    for(int i=0;i<N*N;i++){
      if(rec[i]>=0){
        float K=strata?(.017f*(1-.93f*hard[i])):.015f;
        float e=K*sqrtf(A[i])*g[i]*cool;
        float lim=.45f*g[i]*dx;h[i]-=e<lim?e:lim;
      }
      mean+=h[i];
    }
    mean/=N*N;
    memset(B,0,sizeof B);
    for(int y=0;y<N;y++)for(int x=0;x<N;x++){
      int i=I(x,y);
      float rep=strata?.74f+2.9f*hard[i]:.80f;
      for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){
        if(!j&&!k)continue;
        float d=(j&&k)?2.8284f:2;int n=I(x+k,y+j);
        float drop=h[i]-h[n]-j*S*dx,over=drop-rep*d;
        if(over>0){float m=over*.075f;B[i]-=m;B[n]+=m;}
        else if(drop>0){float m=drop*(strata?.006f:.013f)*(1-hard[i]);B[i]-=m;B[n]+=m;}
      }
    }
    for(int i=0;i<N*N;i++)h[i]+=B[i]-(float)mean;
  }
  FILE*f=fopen(v[2],"wb");fwrite(h,4,N*N,f);fwrite(A,4,N*N,f);fwrite(hard,4,N*N,f);fclose(f);
}
