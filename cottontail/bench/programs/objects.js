let a=[];for(let i=0;i<2e5;i++)a.push({id:i,n:"x"+i});let r=a.filter(o=>o.id%3==0).map(o=>o.n.length).reduce((x,y)=>x+y,0);
console.log(String(r))