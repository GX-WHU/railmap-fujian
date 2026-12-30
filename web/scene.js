"use strict";
const MAJOR=["福州","福州南","厦门北","厦门"];
class Scene {
  constructor(el,rail,options){
    this.el=el;this.rail=rail;this.opts=options;
    this.canvas=document.getElementById("traffic");
    this.ctx=this.canvas.getContext("2d");
    this.scale=1;this.dx=0;this.dy=0;this.hits=[];this.stationBoxes=[];this.block=[];
  }
  zoom(factor,x=this.w/2,y=this.h/2){
    const s=clamp(this.scale*factor,.68,150),ratio=s/this.scale;
    this.dx=this.dx*ratio+(x-this.w/2)*(1-ratio);
    this.dy=this.dy*ratio+(y-this.h/2)*(1-ratio);
    this.scale=s;this.transform();
  }
  center(x,y,z=this.scale){
    this.scale=z;this.dx=-x*this.fit*z;this.dy=-y*this.fit*z;this.transform();
  }
  hit(x,y){
    for(let i=this.hits.length-1;i>=0;i--){
      let h=this.hits[i],b=h.box;
      if(x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3])return h;
    }
    for(let h of this.stationBoxes){
      let b=h.box;if(x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3])return h;
    }
    return null;
  }
  draw(active,selected,follow){
    const c=this.ctx,w=this.w,h=this.h,light=isLight();
    c.clearRect(0,0,w,h);this.hits=[];
    let parked={},moving=[],focus;
    for(let p of active){
      const [x,y,angle]=this.pos(p);
      let v={p,x,y,angle,selected:p.tr===selected};
      if(v.selected)focus=v;
      if(p.s.at)(parked[p.s.n]??=[]).push(v);
      else moving.push(v);
    }
    if(follow&&focus)this.center(focus.x,focus.y);
    const blocks=this.block.slice();
    if(!this.mini)blocks.push([6,6,w<600?233:297,88],[w-(w<600?154:310),5,w,w<600?98:65],[w-64,h-223,w,h-23],[0,h-(w<750?74:42),w,h]);
    if(follow)blocks.push([w/2-92,12,w/2+92,58]);
    let pins=[];
    for(let v of moving){
      const {angle,p}=v;
      const px=v.x*this.k+this.left,py=v.y*this.k+this.top;
      if(px<-10||px>w+10||py<-10||py>h+10)continue;
      const lane=this.geo?0:1.8;
      let x=px-Math.sin(angle)*lane, y=py+Math.cos(angle)*lane;
      v.px=x;v.py=y;
      const box=[x-7,y-7,x+7,y+7];
      blocks.push(box);this.hits.push({box,p});pins.push(v);
    }
    for(let [name,list] of Object.entries(parked)){
      let v=list[0],x=v.x*this.k+this.left,y=v.y*this.k+this.top;
      if(x<-30||x>w+30||y<-30||y>h+30)continue;
      const selectedHere=list.some(m=>m.selected);
      const offset=name===this.station?[14,-12]:null;
      const size=this.scale<1.5&&!selectedHere?7:10,bx=x+(offset?.[0]??-12),by=y+(offset?.[1]??-12);
      if(!this.mini&&!selectedHere&&this.scale<1.7&&name!==this.station)continue;
      let box=[bx-size-2,by-size-2,bx+size+2,by+size+2];
      blocks.push(box);this.hits.push({box,group:list.map(m=>m.p),name});
      c.beginPath();c.arc(bx,by,size,0,7);c.fillStyle=selectedHere?"#fff":"#ffd083";c.fill();
      c.strokeStyle="#101a26";c.lineWidth=2;c.stroke();
      c.font='bold '+(size+2)+'px "Segoe UI",sans-serif';c.fillStyle="#1a1920";c.textAlign="center";c.textBaseline="middle";c.fillText(list.length,bx,by+.4);
      if(selectedHere){
        c.lineWidth=2;c.strokeStyle="#ffe58c";c.beginPath();c.arc(x,y,this.geo?21:18,0,7);c.stroke();
      }
    }
    const overlap=b=>blocks.some(k=>k[0]<b[2]&&k[2]>b[0]&&k[1]<b[3]&&k[3]>b[1]);
    pins.sort((a,b)=>Number(b.selected)-Number(a.selected)||a.p.tr.key-b.p.tr.key);
    const font=clamp(11.5+(this.scale-1)*1.2,11,14);
    c.font='600 '+font+'px Consolas,"Courier New",monospace';
    c.textAlign="center";c.textBaseline="middle";
    for(let v of pins){
      if(!v.selected&&!this.opts.labels)continue;
      if(!this.mini&&!v.selected&&this.scale<1.7){
        if(this.w<700||v.p.tr.key%6||this.selected)continue;
      }
      let x=v.px,y=v.py,code=v.p.s.code,ww=Math.ceil(c.measureText(code).width)+12,hh=font+7;
      let color=v.selected?(light?"#a44b00":"#ffdf81"):light?v.p.tr.type.ink:v.p.tr.color;
      let orientation=Math.abs(Math.sin(v.angle))>.68;
      let ox=(ww/2+10),oy=hh/2+10,dirs=orientation?[[ox,0],[-ox,0],[0,-oy],[0,oy]]:[[0,-oy],[0,oy],[ox,0],[-ox,0]];
      dirs.push([ox,-oy],[-ox,-oy],[ox,oy],[-ox,oy],[0,-oy-20],[0,oy+20]);
      if(v.selected){
        for(const distance of [44,68,92,116])for(const dx of [0,ox,-ox,2*ox,-2*ox])dirs.push([dx,-distance],[dx,distance]);
      }
      let box,ax,ay;
      for(const [dx,dy] of dirs){
        ax=x+dx;ay=y+dy;
        let b=[ax-ww/2-1,ay-hh/2-1,ax+ww/2+1,ay+hh/2+1];
        if(b[0]<1||b[1]<1||b[2]>w-1||b[3]>h-1||overlap(b))continue;
        box=b;break;
      }
      if(!box)continue;
      blocks.push(box);this.hits.push({box,p:v.p});
      c.strokeStyle=color+"8c";c.lineWidth=1;
      c.beginPath();c.moveTo(x,y);c.lineTo(ax,ay);c.stroke();
      c.beginPath();c.roundRect(ax-ww/2,ay-hh/2,ww,hh,4);
      c.fillStyle=v.selected?color:light?"#fffffffa":"#0b1625";c.fill();c.strokeStyle=color+(v.selected?"ff":"aa");c.stroke();
      c.fillStyle=v.selected?(light?"white":"#131c27"):color;c.fillText(code,ax,ay+.6);
    }
    for(let i=pins.length-1;i>=0;i--){
      const v=pins[i],color=v.selected?(light?"#ce6106":"#ffdf81"):light?v.p.tr.type.ink:v.p.tr.color;
      c.save();c.translate(v.px,v.py);c.rotate(v.angle);if(!this.mini&&!v.selected&&this.scale<2)c.scale(.68,.68);
      if(v.selected){c.strokeStyle=color;c.lineWidth=1.7;c.beginPath();c.arc(0,0,12,0,7);c.stroke();}
      Stock.marker(c,v.p.tr,light,color);
      if(v.p.tr.pass){c.strokeStyle="#fff";c.lineWidth=1;c.setLineDash([2,2]);c.beginPath();c.arc(0,0,9,0,7);c.stroke();}
      c.restore();
    }
  }
}
