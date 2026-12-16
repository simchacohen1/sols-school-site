'use strict';
/* Asks the school server about watch passes (principal's watch-only Live Screens view). Used by the principal's page and the teacher's lesson page.
   The server decides everything (own school, own classes): see backend/functions/class-pointer-watch-core.cjs. */
(function(root){
  const endpoint='https://us-central1-b3-games.cloudfunctions.net/classPointerWatchAuth';
  async function post(body){
    const user=root.firebase&&firebase.auth().currentUser;
    if(!user)throw Object.assign(new Error('Please sign in again.'),{status:401});
    let response;
    try{response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify(body)})}
    catch{throw Object.assign(new Error('Could not reach the school server. Check your internet.'),{status:0})}
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data.ok)throw Object.assign(new Error(data.error||'The watch view is not available right now.'),{status:response.status});
    return data;
  }
  root.ClassPointerWatchAuth={post};
})(window);
