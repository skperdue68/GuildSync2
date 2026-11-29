import {googleContext,sheetsRequest} from './google-sheets-banking-sync.js';
import {removeMoveReviewRequests} from './sheets-move-review.js';

// Called only after Apps Script verifies a distinct archive and reproduces source
// sharing. Cleanup failure prevents the archive operation from authorizing reset.
export async function clearArchiveMoveReviews(archiveId,sourceId,{context=googleContext,request=sheetsRequest}={}) {
 if(typeof archiveId!=='string'||!archiveId.trim()||archiveId===sourceId)throw Error('Review cleanup requires a distinct verified archive.');
 const {token,url}=await context(archiveId);
 const book=await request(token,url+'?fields=sheets(properties,conditionalFormats)');
 const requests=removeMoveReviewRequests(book);
 if(requests.length)await request(token,url+':batchUpdate',{method:'POST',body:JSON.stringify({requests})});
 return requests.length;
}
