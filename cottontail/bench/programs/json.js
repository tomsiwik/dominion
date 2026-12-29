let o=[];for(let i=0;i<2e4;i++)o.push({id:i,name:"item"+i,t:[i,i+1]});let r=0;for(let k=0;k<5;k++)r+=JSON.stringify(JSON.parse(JSON.stringify(o))).length;
console.log(String(r))