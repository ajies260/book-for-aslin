import {Adapter,Book,Format} from './types';

const SEARCH='https://openlibrary.org/search.json';
const USER_AGENT='FOR-YOU-Books/1.0 (free public access catalog)';
type Work={key?:string;title?:string;author_name?:string[];first_publish_year?:number;cover_i?:number;ia?:string[];public_scan_b?:boolean;ebook_access?:string;language?:string[];subject?:string[];isbn?:string[]};
type Result={docs:Work[];numFound?:number;num_found?:number;start?:number};
type WorkMapOptions={requireYear?:boolean;requireArchive?:boolean};
const categoryRules:Record<string,RegExp>={Education:/education|textbook|teaching|pedagogy|school|curriculum|instruction|learning/i,History:/history|historical/i,Geography:/geography|countries|world|civilization/i,Astronomy:/astronomy|stars|planets|universe/i,Science:/science|biology|physics|mathematics|technology/i,Nature:/nature|animals|plants|ecology/i,Culture:/culture|customs|folklore|civilization/i,Travel:/travel|description and travel/i,Philosophy:/philosophy|ethics/i,Biography:/biography|autobiography|memoir/i,Law:/law|legislation|legal/i,Poetry:/poetry|poem|verse/i,Religion:/religion|theology|bible/i,Romance:/romance|love stories|courtship/i,'Comics & Cartoons':/comic|cartoon|manga|graphic novel/i,'Comedy & Humor':/comedy|humor|humour|wit|satire|parody/i,Mystery:/mystery|detective|crime fiction/i,Fiction:/fiction|novel|short stories/i,Children:/children|juvenile|fairy tales/i,'Brain & Mind':/brain|neuroscience|cognition|cognitive psychology|neuropsychology/i,Bible:/\bbible\b|biblical studies|bible stories/i,'General Knowledge':/general knowledge|trivia|encyclop|almanac|reference|facts and information/i};
const languageCode=(codes:string[]=[]):string=>({eng:'en',tam:'ta',hin:'hi',fra:'fr',spa:'es',deu:'de',ita:'it',por:'pt',rus:'ru',ben:'bn',ara:'ar',zho:'zh'}[codes[0]||'']||codes[0]||'en');
const inMemory=new Map<string,Book>();
export function mapWork(work:Work,options:WorkMapOptions={}):Book|null{
 const requireYear=options.requireYear!==false,requireArchive=options.requireArchive!==false;
 const workId=work.key?.split('/').pop(),archiveId=work.ia?.[0];
 if(work.ebook_access&&work.ebook_access!=='public')return null;
 const publiclyAccessible=work.ebook_access==='public'||work.public_scan_b===true;
 const year=typeof work.first_publish_year==='number'&&work.first_publish_year>0&&work.first_publish_year<=2026?work.first_publish_year:undefined;
 if(!workId||!work.title||!publiclyAccessible)return null;
 if(requireYear&&!year)return null;
 if(requireArchive&&!archiveId)return null;
 const id=archiveId?`openlibrary:${workId}:${archiveId}`:`openlibrary:${workId}`,sourceUrl=`https://openlibrary.org/works/${workId}`,readUrl=archiveId?`https://archive.org/stream/${encodeURIComponent(archiveId||workId)}?ui=embed`:'';
 const subjects=work.subject||[],categories=Object.entries(categoryRules).filter(([,rx])=>subjects.some(s=>rx.test(s))).map(([name])=>name);
 const olid=`OL${workId}W`,isbn=work.isbn?.find(Boolean);
 const coverIds=[work.cover_i?`id:${work.cover_i}`:'',isbn?`isbn:${isbn}`:'',`olid:${olid}`].filter(Boolean);
 const coverUrl=`https://covers.openlibrary.org/b/${coverIds[0].split(':')[0]}/${encodeURIComponent(coverIds[0].split(':').slice(1).join(':'))}-M.jpg?default=false`;
 let book:Book={id,source:'Open Library · Internet Archive',sourceUrl,title:work.title,authors:work.author_name?.join(', ')||'Unknown author',year,coverUrl,coverIds,coverId:work.cover_i,olid,isbn,language:languageCode(work.language),license:'Free public-access ebook · check edition rights',rightsBasis:'Open Library marks this ebook as public access. Check the specific edition’s rights information on the source record.',countryRestrictions:'Digital access and copyright rules can vary by country and edition.',attribution:'Catalog record: Open Library. Digitized copy and reader: Internet Archive.',formats:readUrl?[{type:'HTML',url:readUrl}]:[],categories:categories.length?categories:['Other']};
 if(archiveId==='1f4762fd-0b83-4fd5-b5dd-7290d347f171'||work.title.toLocaleLowerCase().replace(/[^a-z0-9]+/g,' ').trim()==='mobile personalization the history and theory of mobile streaming media')book={...book,title:'Mobile Personalization: The History and Theory of Mobile Streaming Media',source:'MediaStudies.Press · Open Access',sourceUrl:'https://www.mediastudies.press/mobile-personalization',authors:'Justin Grandinetti and Charles Ecenbarger',year:2026,license:'Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0)',rightsBasis:'The publisher releases this edition under CC BY-NC 4.0, which permits non-commercial reuse with attribution.',countryRestrictions:'Non-commercial use only. Keep the author, publisher, and CC BY-NC 4.0 attribution with reused text.',attribution:'Justin Grandinetti, Mobile Personalization: The History and Theory of Mobile Streaming Media. MediaStudies.Press, 2026. Licensed CC BY-NC 4.0.',formats:[{type:'TXT',url:`https://archive.org/download/${encodeURIComponent(archiveId||workId)}/${encodeURIComponent(archiveId||workId)}_djvu.txt`}]};
 inMemory.set(id,book);return book;
}
async function query(q:string,language:string|undefined,page:number,sort='new'){
 const u=new URL(SEARCH);
 u.searchParams.set('q',q);
 u.searchParams.set('fields','key,title,author_name,first_publish_year,cover_i,ia,public_scan_b,ebook_access,language,subject,isbn');
 u.searchParams.set('limit','40');
 u.searchParams.set('page',String(page));
 u.searchParams.set('sort',sort==='old'?'old':'new');
 if(language&&language!=='all'){
  const olLang=({en:'eng',ta:'tam',hi:'hin',fr:'fre',es:'spa',de:'ger'} as Record<string,string>)[language]||language;
  u.searchParams.set('q',`${q} AND language:${olLang}`);
 }
 const r=await fetch(u,{headers:{'User-Agent':USER_AGENT},signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error(`Open Library ${r.status}`);
 return await r.json() as Result;
}
async function run(q:string,language?:string,page=1,sort='new'){
 const result=await query(q,language,page,sort),books=result.docs.map(work=>mapWork(work)).filter((b):b is Book=>!!b),total=result.numFound??result.num_found??0;
 return {books,total,next:(result.start||0)+result.docs.length<total?String(page+1):null};
}
export const openLibrary:Adapter&{discover(language?:string,page?:number,topic?:string,sort?:string):Promise<{books:Book[];total?:number;next?:string|null}>}={id:'openlibrary',async search(q,language,page=1){return run(`(${q}) AND ebook_access:public AND ia:*`,language,page);},async discover(language,page=1,topic='',sort='new'){const topics:Record<string,string>={'education':'(subject:education OR subject:textbooks OR subject:teaching OR subject:pedagogy OR subject:schools OR subject:curriculum OR subject:instruction OR subject:learning)','general-knowledge':'(subject:"general knowledge" OR subject:trivia OR subject:encyclopedias OR subject:almanacs OR subject:reference)','comics-cartoon':'(subject:comics OR subject:cartoons OR subject:manga OR subject:"graphic novels")','comedy-humor':'(subject:comedy OR subject:humor OR subject:humour OR subject:satire OR subject:parody)','mystery':'(subject:mystery OR subject:detective OR subject:"crime fiction")','horror':'(subject:horror OR subject:"ghost stories" OR subject:supernatural)','romance':'(subject:romance OR subject:"love stories")','fiction':'subject:fiction','classics':'(subject:"classics" OR subject:"classic literature" OR subject:"literary classics" OR subject:"classic fiction")','story-books':'(subject:"short stories" OR subject:"adventure stories" OR subject:"fairy tales" OR subject:folklore OR subject:fiction OR subject:juvenile fiction)','biography':'(subject:biography OR subject:autobiography OR subject:memoir)','poetry':'subject:poetry','religion':'(subject:religion OR subject:theology)','children':'(subject:children OR subject:juvenile OR subject:"fairy tales")','brain-mind':'(subject:brain OR subject:neuroscience OR subject:cognition OR subject:psychology OR subject:neuropsychology)','bible':'(subject:bible OR subject:biblical OR subject:"bible stories")','tamil-nadu':'(subject:"Tamil Nadu" OR subject:"Tamil literature" OR subject:"South India")'};const topicTerm=topic?(topics[topic]||`subject:${topic}`)+' AND ':'';return run(`${topicTerm}ebook_access:public AND ia:*`,language,page,sort);},async getDetails(id){return inMemory.get(id)||null;},getReadableFormats:b=>b.formats,async health(){try{const r=await fetch(`${SEARCH}?q=ebook_access%3Apublic&limit=1`,{headers:{'User-Agent':USER_AGENT},signal:AbortSignal.timeout(5000)});return r.ok}catch{return false}}};
