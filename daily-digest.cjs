// AUTO daily digest → Telegram (admin đăng tay). Gửi bằng CURL. KHÔNG đụng Facebook. v2: + KỊCH BẢN REEL.
// v3 (04/07/2026, Growth Playbook Đợt 1): + PHÒNG TRỐNG HÔM NAY (tồn kho THẬT, OTA DB read-only)
//   + GBP POST TUẦN mỗi thứ Hai. Test riêng: `node daily-digest.cjs --avail-test` (chỉ gửi block mới).
const ROOT='/opt/vp-marketing';
const { generateTodayPlan } = require(ROOT+'/dist/services/product-auto-post/orchestrator');
const { generateReelScript } = require(ROOT+'/dist/services/product-auto-post/caption-generator');
const m=require(ROOT+'/dist/db'); const getSetting=m.getSetting; const db=m.db;
const { execFileSync } = require('child_process');
(async()=>{
  const chatId=getSetting('telegram_admin_chat_id'); const token=getSetting('telegram_bot_token')||process.env.TELEGRAM_BOT_TOKEN;
  if(!chatId||!token){console.log('MISSING chat_id/token');process.exit(1);}
  const tg=(method,params)=>{const args=['-s','--max-time','30','-X','POST','https://api.telegram.org/bot'+token+'/'+method];for(const k in params)args.push('--data-urlencode',k+'='+params[k]);try{return execFileSync('curl',args,{maxBuffer:1<<21}).toString();}catch(e){return 'CURL_ERR '+(e.message||'');}};
  const sendMsg=(t)=>{const r=tg('sendMessage',{chat_id:chatId,text:t.slice(0,4090)});let ok=false;try{ok=JSON.parse(r).ok===true;}catch(e){}return ok;};

  // ═══ v3: PHÒNG TRỐNG HÔM NAY + GBP POST thứ Hai — dữ liệu THẬT, đăng tay (luật trung thực) ═══
  const sendAvailability=async()=>{
    try{
      let ro=process.env.DATABASE_URL_BOT_MKT_RO;
      if(!ro){try{ro=(require('fs').readFileSync(ROOT+'/.env','utf8').match(/^DATABASE_URL_BOT_MKT_RO=(.+)$/m)||[])[1];}catch(e){}}
      if(!ro){console.log('AVAIL_SKIP no RO url');return;}
      const {Client:PgClient}=require(ROOT+'/node_modules/pg');
      const pg=new PgClient({connectionString:String(ro).trim().replace(/^"|"$/g,'').split('?')[0]});
      await pg.connect();
      const q=await pg.query("SELECT h.name, h.city, COUNT(*)::int AS n FROM rooms r JOIN hotels h ON h.id=r.hotel_id WHERE r.status='available' AND h.status='active' AND h.deleted_at IS NULL GROUP BY h.name, h.city ORDER BY h.name");
      await pg.end();
      if(!q.rows.length){console.log('AVAIL none');return;}
      const today=new Date().toISOString().slice(0,10);
      const lines=q.rows.map(r=>'• '+r.name+': còn '+r.n+' phòng trống hôm nay');
      sendMsg('🏠 PHÒNG TRỐNG HÔM NAY ('+today+') — dán lên Zalo OA / Google Business:\n\n'+lines.join('\n')+'\n\n👉 Đặt trực tiếp tại sondervn.com — tự nhận phòng bằng mã PIN, không chờ lễ tân.');
      if(new Date().getDay()===1){
        const posts=q.rows.map(r=>'📍 '+r.name+(r.city?' ('+r.city+')':'')+'\n"Tuần này '+r.name+' vẫn mở đặt trực tiếp — tự nhận phòng bằng mã PIN 24/7, phòng thật ảnh thật đã kiểm định tận nơi. Đặt tại sondervn.com"').join('\n\n');
        sendMsg('🗂 GBP POST TUẦN (thứ Hai — dán vào từng hồ sơ Google Business, kèm 1-2 ảnh thật):\n\n'+posts);
      }
    }catch(e){console.log('AVAIL_ERR '+(e&&e.message));}
  };
  if(process.argv.includes('--avail-test')){await sendAvailability();console.log('AVAIL_TEST done');process.exit(0);}

  let plan; try{plan=await generateTodayPlan();}catch(e){console.log('GEN_ERR '+(e&&e.message));process.exit(1);}
  let caption=plan&&plan.caption; let imageUrl=plan&&plan.image&&plan.image.url; let angle=plan&&plan.angle;
  const today=new Date().toISOString().slice(0,10);
  if(!caption){try{const row=db.prepare("SELECT caption_draft,image_url,angle FROM auto_post_plan WHERE scheduled_date=? ORDER BY id DESC LIMIT 1").get(today);if(row){caption=row.caption_draft;imageUrl=imageUrl||row.image_url;angle=angle||row.angle;}}catch(e){}}
  if(!caption){const reason=(plan&&plan.reason)||'unknown';sendMsg('⚠️ DIGEST '+today+': sáng nay CHƯA tạo được bài tự động.\nLý do: '+reason+'\n\n→ Thường do khách sạn thiếu ảnh hoặc hết KS đủ điều kiện. Vào sondervn.com bổ sung ảnh cho KS, hoặc thêm KS vào mạng lưới marketing.');console.log('NO_CAPTION reason='+reason+' (alert sent)');await sendAvailability();process.exit(1);}
  if(imageUrl){const isBrand=String(imageUrl).includes('og-image.jpg');tg('sendPhoto',{chat_id:chatId,photo:imageUrl,caption:isBrand?'🖼 (Ảnh BRAND tạm — KS chưa có ảnh thật, hãy chụp/đổi ảnh thật khi đăng)':'🖼 Ảnh gợi ý cho bài hôm nay'}); }
  const capText='📅 BÀI FACEBOOK HÔM NAY ('+today+(angle?' · '+angle:'')+')\n\n'+caption+'\n\n➡️ Copy nội dung + tải ảnh trên → đăng lên Facebook Page (đăng tay, bot KHÔNG tự đăng).';
  const okCap=sendMsg(capText);
  let reel=null; try{reel=await generateReelScript(caption);}catch(e){}
  let okReel=false;
  if(reel){ okReel=sendMsg('🎬 KỊCH BẢN VIDEO NGẮN (REEL) HÔM NAY\n\n'+reel+'\n\n📱 Quay bằng điện thoại 15-25s rồi đăng Reels — video reach gấp 5-10 lần bài thường.'); }
  await sendAvailability();
  console.log('cap='+(okCap?'OK':'FAIL')+' reel='+(reel?(okReel?'OK':'SEND_FAIL'):'NONE'));
  process.exit(okCap?0:1);
})();
