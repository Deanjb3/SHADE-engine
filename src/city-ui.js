const wardUI={
  recover(items,{key,pool,validate,clashes}){
    const byKey=new Map(pool.map(site=>[key(site),site]))
    const accepted=[]
    for(const item of items){
      const site=item.manual?validate(item):byKey.get(key(item))
      if(!site||key(site)!==key(item))throw Error('Unknown candidate or invalid geometry')
      if(accepted.some(other=>clashes(site,other)))throw Error('Placement conflict')
      accepted.push(site)
    }
    return accepted
  },
  signature({mode,rates,cap,counts,strategy,locked,excluded,enforce,phase,grown,matched}){
    return JSON.stringify([mode,rates,cap,counts,strategy,locked,excluded,enforce,matched,locked?null:[phase,grown]])
  },
  cap(value){
    const amount=Number(value)
    return String(value??'').trim()!==''&&Number.isSafeInteger(amount)&&amount>=0?amount:NaN
  },
}
if(typeof module!=='undefined')module.exports=wardUI
