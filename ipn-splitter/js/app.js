
"use strict";
/* ============================================================
   Every string the interface can show, in both languages.
   Values that are numbers, MIDs, account numbers or file names are
   passed through untranslated — they read the same either way.
   ============================================================ */
const I18N = {
en:{
  dir:"ltr", other:"العربية", otherLabel:"AR",
  dedOpen:"Deduct from a MID", dedBtn:"Deduct", dedAmt:"Amount to deduct", dedWhy:"Reason (optional)", dedPick:"— choose the MID —",
  dedSave:"Deduct", dedDrop:"Remove the deduction", dedBefore:"Before", dedLeft:"Goes out", dedSub:(p)=>`${p.full} − ${p.ded} deducted`,
  amtEdit:"Amount. Type to change it", amtUndo:"Back to the uploaded amount", amtBad:(p)=>`"${p.v}" is not an amount above zero, so nothing changed.`, amtSub:(p)=>`${p.full} uploaded`,
  mAmt:(p)=>`${p.mid} — ${p.store}: amount changed from ${p.was} to ${p.now}, in the bank file and the breakdown. The tracker keeps the uploaded amount.`,
  mAmtUp:(p)=>`${p.mid} — ${p.store}: amount raised from ${p.was} to ${p.now}, which is ${p.diff} more than the uploaded file. The tracker keeps the uploaded amount.`,
  dedNoMid:"Choose the MID", dedNoAmt:"Type an amount above zero", dedTooBig:(p)=>`More than this MID has (${p.max})`,
  mDed:(p)=>`${p.mid} — ${p.store}: ${p.ded} deducted from ${p.full}, so ${p.net} goes out, in the bank file and the breakdown.${p.why?" Reason: "+p.why+".":""}`,
  mDedTooBig:(p)=>`${p.mid}: the deduction (${p.ded}) is more than what is loaded for it now (${p.full}). Change the deduction.`,
  rsOpen:"Resend a transfer", mfOpen:"Enter by hand", newBatch:"New batch", newBatchSure:(p)=>`${p.n} not sent to the tracker. Clear anyway?`,
  rsOnly:"Resend only. Nothing else is in this file:", rsMore:"Add another", rsStop:"Cancel the resend", rsQ:"Amount, name, MID or account",
  rsWhy:"Why is it going again?", rsRejected:"Rejected", rsReturned:"Returned", rsAdd:"Resend this transfer only", rsBack:"Back",
  rsNeedWhy:"Choose Rejected or Returned", rsNoAccount:"An account number is needed",
  rsNone:"No match. If it went out before today's update, upload its file first, then search here.", rsEmpty:"No saved transfers yet. Upload the file it was in, then pick it here.",
  rsHere:"in the loaded file", rsAgain:(p)=>`already resent ${p.when} · ${p.why}`,
  rsMarks:"Its batch is not marked transferred yet. Continuing marks that batch transferred, so the others in it can't go out twice.",
  rsTwice:(p)=>`This one was already resent on ${p.when} (${p.why}). Continue only if that resend came back too.`,
  
  mResend:(p)=>`${p.name} · ${p.acct} · ${p.total} goes out again: ${p.why}. Original date ${p.when}.`,
  mResentBefore:(p)=>`${p.name} · ${p.total} was already resent on ${p.when} (${p.why}). Make sure that one came back before sending it again.`,
  btnResend:"Resend one", curT:"This batch", close:"Close", notes:(p)=>`${p.n} ${p.n===1?"note":"notes"}`, trxN:(p)=>`${p.n} ${p.n===1?"transaction":"transactions"}`,
  vDone:"Marked transferred", mDone:"This batch is marked transferred. Press New batch to start the next one.", colBatch:"Batch",
  title:"Instant settlement",
  themeLight:"Light", themeDark:"Dark",

  tIn:"Settlement input", tBank:"Bank upload file", tBd:"Finance breakdown",
  subFiles:(p)=>`${p.f} ${p.f===1?"file":"files"} · ${p.m} ${p.m===1?"MID":"MIDs"}`,
  subRecords:(p)=>`${p.n} ${p.n===1?"record":"records"}`,
  subLines:(p)=>`${p.n} ${p.n===1?"line":"lines"}`,
  vIdle:"Load a file to start",
  vTied:"Tied out to the piastre — safe to upload",
  vPick:"Blocked — choose the bank name below",
  vBlock:"Blocked — clear the checks below",

  dropBig:"Instant settlement files",
  dropSmall:".xlsx exports containing a Request Info sheet",
  fileMids:(p)=>`${p.n} ${p.n===1?"MID":"MIDs"} · ${p.total}`,
  errNoRequestInfo:"no Request Info sheet",
  errNoRows:"the Request Info sheet has no rows",
  errDuplicate:"already loaded — a second copy would pay twice",
  errTooMany:(p)=>`over the ${p.n}-file limit`,

  s2:"Set the transfer rules",
  fCap:"Largest amount in one record",
  fSplit:"How to split an amount above the limit",
  fSplitEqual:"Into equal records",
  fSplitFill:"Fill to the limit, then the rest",
  fRouting:"How the bank is identified",
  fRoutingBank:"By bank name — column E",
  fRoutingSwift:"By SWIFT code — column F",
  fRoutingBoth:"Both columns",
  fBankList:"Include the hidden bank list and dropdown, as the template has it",
  fReason:"Reason written on every row",
  fGroup:"When one account has several MIDs",
  fGroupAccount:"Pay it as one transfer",
  fGroupMid:"Pay each MID separately",
  fBatch:"Batch number",
  fDate:"Transfer date",
  egSplit:(p)=>`${p.total} → ${p.n} × ${p.each}`,
  egSplitFill:(p)=>`${p.total} → ${p.parts}`,
  egSplitNone:"Nothing loaded is above the limit",

  
  lvBlock:"Blocker", lvPick:"Choose", lvWarn:"Review", lvInfo:"Note", lvPass:"Tied",
  pickPlaceholder:"— select the bank —",

  s4:"Bank upload file", 
  s5:"Finance breakdown", 
  s6:"Tracker rows", 
  logCols:(p)=>`${p.n} ${p.n===1?"row":"rows"} · columns A–K`,
  dlBank:"Download bank file", dlBd:"Download breakdown",
  copyLog:"Copy rows for the log",
  copied:(p)=>`Copied ${p.n} ${p.n===1?"row":"rows"}`,
  copyFail:"Copy blocked — select the table instead",
  noRecords:"No records yet.", noRequests:"No requests yet.",
  agent:"Agent", dateAs:"Date as", headerRow:"Header row",
  trTo:"Tracker", trChange:"Change", trComment:"Comment", trUrl:"Tracker sheet link", trTab:"Tab", trAuto:"Send automatically on upload", trSave:"Save",
  total:"Total",

  hName:"BeneficiaryName", hAcct:"Account / IBAN", hCard:"Card", hWallet:"WalletNumber",
  hBank:"AccountBank", hSwift:"SWIFT", hAmount:"TransferAmount", hReason:"PaymentReason", hBanks:"Banks",
  hMid:"MID", hStore:"Store Name", hSum:"Amount",
  hCount:"Count of TRX", hGross:"Amount", hSettled:"Settled amount",
  hExtra:"Extra fee", hTransfer:"Transfer fee", hVat:"Vat", hTransferred:"Transferred amount",
  hDate:"Date", hAgent:"Agent",
  empty:"empty", partOf:(p)=>`${p.i} of ${p.n}`, wasLabel:(p)=>`was: ${p.raw}`,


  mHolderConflict:(p)=>`Account ${p.acct} is listed under more than one holder name: ${p.names}. Confirm the correct beneficiary before uploading.`,
  mHolderSpelling:(p)=>`Account ${p.acct} is spelled ${p.n} ways across the files (${p.names}). Same beneficiary, so "${p.used}" is the one written — click it in the table to change it.`,
  mMidTwoAccounts:(p)=>`${p.mid} points to more than one account number: ${p.accts}. Confirm which account is current.`,
  mDuplicateAmount:(p)=>`${p.amount} appears twice for account ${p.acct} — ${p.midA} from ${p.srcA} and ${p.midB} from ${p.srcB}. If that is one request counted twice, drop a file before you upload.`,
  fWCap:"Largest amount in one wallet record",
  fWName:"Put the beneficiary name on wallet rows too",
  
  mNoWallet:(p)=>`${p.mid} — ${p.store} is a wallet payout but carries no wallet number in ${p.src}.`,
  mBadWallet:(p)=>`${p.mid} — ${p.store} has "${p.wallet}" as a wallet number. An Egyptian mobile wallet is 11 digits starting 010, 011, 012 or 015. Check it before uploading.`,
  mWalletZero:(p)=>`${p.mid} — ${p.store}: the wallet number reads ${p.raw} in the file, which has lost its leading zero to a numeric cell. It is written as ${p.fixed}.`,
  s7:"Transfers log", 
  ledgerEmpty:"Nothing recorded yet. The first upload starts the ledger.",
  
  stPending:"Not decided", stTransferred:"Transferred", stNot:"Not transferred",
  btnTransferred:"Mark transferred", btnNot:"Mark not transferred", btnForget:"Remove",
  thisUpload:"this upload",
  colWhen:"Recorded", colFiles:"Files", colMids:"MIDs", colTx:"Transactions", colAmount:"Amount", colStatus:"Status",
  ledgerSaveFile:"Save ledger file", ledgerLoadFile:"Load ledger file",
  ledgerImported:(p)=>`Merged — ${p.added} new, ${p.kept} already known`,
  ledgerImportBad:"That file is not a ledger export",
  ledgerNote:"Rows leave this list after 14 days. Paid transfers stay known, so they can't go out twice.",
  mSamePaid:(p)=>`This is the same settlement you already marked transferred on ${p.when} — all ${p.n} transactions, ${p.total}. Sending it again would pay every one of them a second time.`,
  mSamePending:(p)=>`This exact settlement was already uploaded on ${p.when} (${p.files}) and never decided. Settle that entry in the Transfers log before you send this one.`,
  mTxTwiceNow:(p)=>`${p.n} ${p.n===1?"transaction appears":"transactions appear"} in more than one of the files loaded right now (${p.files}), so the amount is being counted twice in this upload. Remove one of the files. Examples: ${p.first}${p.more?` and ${p.more} more`:""}.`,
  mRepeatPaid:(p)=>`${p.n} of these transactions were already marked transferred on ${p.when} (${p.files}, ${p.total}). Sending this file would pay them a second time. Examples: ${p.first}${p.more?` and ${p.more} more`:""}.`,
  mRepeatPending:(p)=>`${p.n} of these transactions were already uploaded on ${p.when} (${p.files}) and that upload has not been decided yet. Settle it in the Transfers log before you send this one. Examples: ${p.first}${p.more?` and ${p.more} more`:""}.`,
  mRepeatNot:(p)=>`${p.n} of these transactions appear in an earlier upload from ${p.when} (${p.files}) that was marked not transferred. Re-sending them is fine if that is what you intend. Examples: ${p.first}${p.more?` and ${p.more} more`:""}.`,
  mNoStorage:()=>`This browser will not keep the ledger between sessions, so nothing is remembered after you close the tab. Save the ledger file and load it back each time.`,
  fWSwift:"SWIFT code for wallet transfers",
  mfKind:"Paying to", mfKindAccount:"Bank account", mfKindWallet:"Mobile wallet",
  mfName:"Beneficiary name", mfDest:"Account or wallet number", mfBank:"Bank",
  mfMid:"MID (for the breakdown)", mfStore:"Store name (optional)",
  mfAdd:"Add transfer", mfClear:"Clear all",
  mfAccountPh:"account or IBAN", mfWalletPh:"01xxxxxxxxx",
  mfViaSwift:"by SWIFT",
  mfAccount:"an account number is needed", mfWallet:"a wallet number is needed",
  mfWalletBad:"the wallet number must be 11 digits starting 010, 011, 012 or 015",
  mfAmount:"an amount above zero is needed",
  mNoWalletSwift:(p)=>`${p.mid} — ${p.store} is a wallet payout with no SWIFT code, and none is set in the transfer rules.`,
  mBankUnknown:(p)=>`"${p.label}" is not one of the ${p.n} names the bank accepts in column E. Choose the matching entry:`,
  mNoAccount:(p)=>`${p.mid} — ${p.store} has no account number in ${p.src}.`,
  mNoSwift:(p)=>`${p.mid} — ${p.store} has no SWIFT code, and the bank file is set to identify banks by SWIFT. Add it to the file's IPN Transfers sheet, or switch to bank name.`,
  mNoBank:(p)=>`${p.mid} — ${p.store} has no bank name, and the bank file is set to identify banks by name. Add it to the file's IPN Transfers sheet, or switch to SWIFT.`,
  mNegative:(p)=>`${p.mid} — ${p.store} has a negative transferred amount (${p.amount}).`,
  mZero:(p)=>`${p.mid} — ${p.store} has a zero transferred amount and was left out.`,
  mPayout:(p)=>`${p.mid} — ${p.store} pays out by "${p.payout}", not bankAccount. Check the destination before uploading.`,
  mBreakdownGap:(p)=>`${p.mid} — ${p.store}: the Breakdown transactions less the ACH fee come to ${p.got} but Request Info asks for ${p.want} (out by ${p.gap}).`,
  mFeeGap:(p)=>`${p.mid} — ${p.store}: settled less fees comes to ${p.got} but the transferred amount reads ${p.want} (out by ${p.gap}). Check the fee columns in ${p.src}.`,
  mCountGap:(p)=>`${p.mid} — ${p.store}: Request Info states ${p.declared} transactions, the Breakdown sheet holds ${p.actual}.`,
  mSplitEqual:(p)=>`${p.name} · ${p.acct} — ${p.total} is above the limit, so it goes out as ${p.n} records of ${p.each} each.`,
  mSplitFill:(p)=>`${p.name} · ${p.acct} — ${p.total} is above the limit, so it goes out as ${p.n} records to the same account.`,
  mManyMids:(p)=>`${p.name} · ${p.acct} — one account receiving ${p.n} MIDs (${p.mids}) in a single transfer.`,
  mMixedBanks:(p)=>`This batch covers ${p.n} banks (${p.banks}) and the bank field applies to every row. Confirm one file is right for all of them, or upload each bank separately.`,
  mTotalMismatch:(p)=>`Control totals disagree — input ${p.a}, bank file ${p.b}, breakdown ${p.c}. Do not upload.`,
  mTied:(p)=>`All three totals agree at ${p.total} across ${p.records} bank ${p.records===1?"record":"records"} and ${p.mids} ${p.mids===1?"MID":"MIDs"}. No record is above ${p.cap}.`,
  mTiedTwoCaps:(p)=>`All three totals agree at ${p.total} across ${p.records} bank ${p.records===1?"record":"records"} and ${p.mids} ${p.mids===1?"MID":"MIDs"}. No account record is above ${p.cap} and no wallet record is above ${p.wcap}.`
},
ar:{
  dir:"rtl", other:"English", otherLabel:"EN",
  dedOpen:"خصم من MID", dedBtn:"خصم", dedAmt:"المبلغ اللي هيتخصم", dedWhy:"السبب (اختياري)", dedPick:"— اختار الـ MID —",
  dedSave:"اخصم", dedDrop:"شيل الخصم", dedBefore:"قبل الخصم", dedLeft:"هيتحوّل", dedSub:(p)=>`${p.full} − ${p.ded} خصم`,
  amtEdit:"المبلغ. اكتب عشان تعدّله", amtUndo:"رجّع المبلغ المرفوع", amtBad:(p)=>`«${p.v}» مش مبلغ أكبر من صفر، فمفيش حاجة اتغيّرت.`, amtSub:(p)=>`${p.full} المرفوع`,
  mAmt:(p)=>`${p.mid} — ${p.store}: المبلغ اتعدّل من ${p.was} لـ ${p.now} في ملف البنك وملف التوزيع. التراكر فاضل بالمبلغ المرفوع.`,
  mAmtUp:(p)=>`${p.mid} — ${p.store}: المبلغ زاد من ${p.was} لـ ${p.now}، يعني ${p.diff} أكتر من الملف المرفوع. التراكر فاضل بالمبلغ المرفوع.`,
  dedNoMid:"اختار الـ MID", dedNoAmt:"اكتب مبلغ أكبر من صفر", dedTooBig:(p)=>`أكبر من اللي للـ MID ده (${p.max})`,
  mDed:(p)=>`${p.mid} — ${p.store}: اتخصم ${p.ded} من ${p.full}، وهيتحوّل ${p.net} في ملف البنك وملف التوزيع.${p.why?" السبب: "+p.why+".":""}`,
  mDedTooBig:(p)=>`${p.mid}: الخصم (${p.ded}) أكبر من المبلغ المرفوع ليه دلوقتي (${p.full}). عدّل الخصم.`,
  rsOpen:"إعادة تحويلة", mfOpen:"تحويلة يدوي", newBatch:"باتش جديد", newBatchSure:(p)=>`${p.n} سطر متبعتش للتراكر. امسح برضو؟`,
  rsOnly:"إعادة تحويل بس، ومفيش حاجة تانية في الملف:", rsMore:"ضيف كمان واحدة", rsStop:"الغي الإعادة", rsQ:"المبلغ أو الاسم أو الـ MID أو الحساب",
  rsWhy:"هتتحول تاني ليه؟", rsRejected:"Rejected (اترفضت)", rsReturned:"Returned (رجعت)", rsAdd:"حوّل دي بس تاني", rsBack:"رجوع",
  rsNeedWhy:"اختار Rejected أو Returned", rsNoAccount:"رقم الحساب لازم يتكتب",
  rsNone:"مفيش نتيجة. لو اتحولت قبل تحديث النهاردة، ارفع ملفها الأول وبعدين دوّر هنا.", rsEmpty:"مفيش تحويلات محفوظة لسه. ارفع الملف اللي كانت فيه، وبعدين اختارها من هنا.",
  rsHere:"في الملف المرفوع", rsAgain:(p)=>`اتحولت تاني قبل كده ${p.when} · ${p.why}`,
  rsMarks:"الباتش بتاعها لسه مش متعلّم إنه اتحوّل. لو كملت هيتعلّم Transferred، عشان باقي التحويلات اللي فيه ماتخرجش مرتين.",
  rsTwice:(p)=>`التحويلة دي اتعادت قبل كده يوم ${p.when} (${p.why}). كمّل بس لو الإعادة دي كمان رجعت.`,
  
  mResend:(p)=>`${p.name} · ${p.acct} · ${p.total} هتخرج تاني: ${p.why}. التاريخ الأصلي ${p.when}.`,
  mResentBefore:(p)=>`${p.name} · ${p.total} اتعادت قبل كده يوم ${p.when} (${p.why}). اتأكد إنها رجعت قبل ما تحولها تاني.`,
  btnResend:"إعادة واحدة", curT:"الباتش ده", close:"إغلاق", notes:(p)=>`ملحوظات: ${p.n}`, trxN:(p)=>`عدد العمليات: ${p.n}`,
  vDone:"متعلّم إنه اتحوّل", mDone:"الباتش ده متعلّم إنه اتحوّل. دوس باتش جديد عشان تبدأ اللي بعده.", colBatch:"الباتش",
  title:"Instant settlement",
  themeLight:"فاتح", themeDark:"داكن",

  tIn:"إجمالي ملفات التسوية", tBank:"ملف الرفع على البنك", tBd:"ملف التوزيع",
  subFiles:(p)=>`${p.f} ملف · ${p.m} MID`,
  subRecords:(p)=>`${p.n} سجل`,
  subLines:(p)=>`${p.n} سطر`,
  vIdle:"ارفع ملف عشان تبدأ",
  vTied:"الإجماليات متطابقة للقرش — تقدر ترفع",
  vPick:"متوقّف — اختار اسم البنك تحت",
  vBlock:"متوقّف — راجع الملاحظات تحت",

  dropBig:"ملفات التسوية الفورية",
  dropSmall:"ملفات ‎.xlsx‎ فيها شيت Request Info",
  fileMids:(p)=>`${p.n} MID · ${p.total}`,
  errNoRequestInfo:"مفيش شيت Request Info",
  errNoRows:"شيت Request Info مفيهوش أي سطور",
  errDuplicate:"الملف ده مرفوع قبل كده — النسخة التانية هتدفع مرتين",
  errTooMany:(p)=>`فوق حد الـ ${p.n} ملف`,

  s2:"اضبط قواعد التحويل",
  fCap:"أكبر مبلغ في السجل الواحد",
  fSplit:"طريقة تقسيم المبلغ اللي فوق الحد",
  fSplitEqual:"سجلات متساوية",
  fSplitFill:"املا للحد الأقصى والباقي في سجل",
  fRouting:"طريقة تحديد البنك",
  fRoutingBank:"باسم البنك — عمود E",
  fRoutingSwift:"بكود السويفت — عمود F",
  fRoutingBoth:"العمودين",
  fBankList:"احتفظ بقايمة البنوك المخفية والقايمة المنسدلة زي التمبلت",
  fReason:"سبب التحويل في كل سطر",
  fGroup:"لو الحساب الواحد عليه أكتر من MID",
  fGroupAccount:"حوّلهم تحويلة واحدة",
  fGroupMid:"حوّل كل MID لوحده",
  fBatch:"رقم الباتش",
  fDate:"تاريخ التحويل",
  egSplit:(p)=>`${p.total} ← ${p.n} × ${p.each}`,
  egSplitFill:(p)=>`${p.total} ← ${p.parts}`,
  egSplitNone:"مفيش مبلغ مرفوع فوق الحد",

  
  lvBlock:"إيقاف", lvPick:"اختار", lvWarn:"مراجعة", lvInfo:"ملحوظة", lvPass:"مطابق",
  pickPlaceholder:"— اختار البنك —",

  s4:"ملف الرفع على البنك", 
  s5:"ملف التوزيع", 
  s6:"سطور التراكر", 
  logCols:(p)=>`${p.n} سطر · أعمدة A–K`,
  dlBank:"نزّل ملف البنك", dlBd:"نزّل ملف التوزيع",
  copyLog:"انسخ سطور السجل",
  copied:(p)=>`اتنسخ ${p.n} سطر`,
  copyFail:"النسخ متوقّف — حدّد الجدول يدوي",
  noRecords:"مفيش سجلات لسه.", noRequests:"مفيش طلبات لسه.",
  agent:"المسؤول", dateAs:"شكل التاريخ", headerRow:"سطر العناوين",
  trTo:"التراكر", trChange:"تغيير", trComment:"Comment", trUrl:"لينك شيت التراكر", trTab:"التاب", trAuto:"ابعت لوحده أول ما أرفع", trSave:"حفظ",
  total:"الإجمالي",

  hName:"BeneficiaryName", hAcct:"Account / IBAN", hCard:"Card", hWallet:"WalletNumber",
  hBank:"AccountBank", hSwift:"SWIFT", hAmount:"TransferAmount", hReason:"PaymentReason", hBanks:"Banks",
  hMid:"MID", hStore:"اسم المتجر", hSum:"المبلغ",
  hCount:"عدد العمليات", hGross:"المبلغ", hSettled:"المبلغ المسوّى",
  hExtra:"رسوم إضافية", hTransfer:"رسوم التحويل", hVat:"ضريبة", hTransferred:"المبلغ المحوّل",
  hDate:"التاريخ", hAgent:"المسؤول",
  empty:"فاضي", partOf:(p)=>`${p.i} من ${p.n}`, wasLabel:(p)=>`كان: ${p.raw}`,


  mHolderConflict:(p)=>`الحساب ${p.acct} مسجّل تحت أكتر من اسم مستفيد: ${p.names}. أكّد المستفيد الصح قبل الرفع.`,
  mHolderSpelling:(p)=>`الحساب ${p.acct} مكتوب بـ ${p.n} طرق مختلفة في الملفات (${p.names}). نفس المستفيد، فـ "${p.used}" هو اللي هيتكتب — دوس عليه في الجدول لو عايز تغيّره.`,
  mMidTwoAccounts:(p)=>`${p.mid} مربوط بأكتر من رقم حساب: ${p.accts}. أكّد الحساب الصح.`,
  mDuplicateAmount:(p)=>`${p.amount} اتكرر مرتين لنفس الحساب ${p.acct} — ${p.midA} من ${p.srcA} و ${p.midB} من ${p.srcB}. لو ده طلب واحد متحسب مرتين، شيل ملف قبل الرفع.`,
  fWCap:"أكبر مبلغ في سجل المحفظة",
  fWName:"اكتب اسم المستفيد في سطور المحافظ كمان",
  
  mNoWallet:(p)=>`${p.mid} — ${p.store} تحويل محفظة بس مفيش رقم محفظة في ${p.src}.`,
  mBadWallet:(p)=>`${p.mid} — ${p.store} رقم المحفظة "${p.wallet}". رقم المحفظة المصري ١١ رقم بيبدأ بـ 010 أو 011 أو 012 أو 015. راجعه قبل الرفع.`,
  mWalletZero:(p)=>`${p.mid} — ${p.store}: رقم المحفظة مكتوب ${p.raw} في الملف، يعني الصفر اللي في الأول ضاع بسبب إن الخانة رقمية. هيتكتب ${p.fixed}.`,
  s7:"سجل التحويلات", 
  ledgerEmpty:"مفيش حاجة متسجّلة لسه. أول رفعة هتبدأ السجل.",
  
  stPending:"لسه متحددش", stTransferred:"اتحوّلت", stNot:"متحوّلتش",
  btnTransferred:"علّمها اتحوّلت", btnNot:"علّمها متحوّلتش", btnForget:"احذف",
  thisUpload:"الرفعة دي",
  colWhen:"اتسجّلت", colFiles:"الملفات", colMids:"MIDs", colTx:"العمليات", colAmount:"المبلغ", colStatus:"الحالة",
  ledgerSaveFile:"احفظ ملف السجل", ledgerLoadFile:"حمّل ملف السجل",
  ledgerImported:(p)=>`اتدمج — ${p.added} جديد، ${p.kept} كان معروف`,
  ledgerImportBad:"الملف ده مش ملف سجل",
  ledgerNote:"السطر بيختفي من هنا بعد أسبوعين. اللي اتحوّل بيفضل معروف عشان مايخرجش مرتين.",
  mSamePaid:(p)=>`دي نفس التسوية اللي علّمت عليها إنها اتحوّلت يوم ${p.when} — كل الـ ${p.n} عملية، ${p.total}. لو بعتّها تاني هتتحوّل لكل واحد فيهم مرة تانية.`,
  mSamePending:(p)=>`التسوية دي بالظبط اترفعت قبل كده يوم ${p.when} (${p.files}) ومتحددتش. اقفل السطر ده في السجل تحت قبل ما تبعت دي.`,
  mTxTwiceNow:(p)=>`${p.n} عملية موجودة في أكتر من ملف من اللي مرفوعين دلوقتي (${p.files})، يعني المبلغ بيتحسب مرتين في الرفعة دي. شيل واحد من الملفات. أمثلة: ${p.first}${p.more?` و ${p.more} غيرهم`:""}.`,
  mRepeatPaid:(p)=>`${p.n} من العمليات دي متعلّم عليها إنها اتحوّلت يوم ${p.when} (${p.files}، ${p.total}). لو بعتّ الملف ده هتتحوّل تاني. أمثلة: ${p.first}${p.more?` و ${p.more} غيرهم`:""}.`,
  mRepeatPending:(p)=>`${p.n} من العمليات دي اترفعت قبل كده يوم ${p.when} (${p.files}) والرفعة دي لسه متحددتش. اقفلها في السجل تحت قبل ما تبعت دي. أمثلة: ${p.first}${p.more?` و ${p.more} غيرهم`:""}.`,
  mRepeatNot:(p)=>`${p.n} من العمليات دي موجودة في رفعة أقدم يوم ${p.when} (${p.files}) متعلّم عليها إنها متحوّلتش. عادي تبعتها تاني لو ده اللي انت عايزه. أمثلة: ${p.first}${p.more?` و ${p.more} غيرهم`:""}.`,
  mNoStorage:()=>`البراوزر ده مش هيحتفظ بالسجل بعد ما تقفل التاب. احفظ ملف السجل وحمّله تاني كل مرة.`,
  fWSwift:"كود السويفت لتحويلات المحافظ",
  mfKind:"التحويل إلى", mfKindAccount:"حساب بنكي", mfKindWallet:"محفظة موبايل",
  mfName:"اسم المستفيد", mfDest:"رقم الحساب أو المحفظة", mfBank:"البنك",
  mfMid:"رقم الـ MID (لملف التوزيع)", mfStore:"اسم المتجر (اختياري)",
  mfAdd:"أضف التحويلة", mfClear:"امسح الكل",
  mfAccountPh:"رقم الحساب أو الآيبان", mfWalletPh:"01xxxxxxxxx",
  mfViaSwift:"بالسويفت",
  mfAccount:"لازم رقم حساب", mfWallet:"لازم رقم محفظة",
  mfWalletBad:"رقم المحفظة لازم ١١ رقم يبدأ بـ 010 أو 011 أو 012 أو 015",
  mfAmount:"لازم مبلغ أكبر من صفر",
  mNoWalletSwift:(p)=>`${p.mid} — ${p.store} تحويل محفظة من غير كود سويفت، ومفيش كود متحدد في قواعد التحويل.`,
  mBankUnknown:(p)=>`"${p.label}" مش من الـ ${p.n} اسم اللي البنك بيقبلهم في عمود E. اختار الاسم المطابق:`,
  mNoAccount:(p)=>`${p.mid} — ${p.store} مفيش رقم حساب في ${p.src}.`,
  mNoSwift:(p)=>`${p.mid} — ${p.store} مفيش كود سويفت، والملف مضبوط إنه يحدد البنك بالسويفت. ضيفه في شيت IPN Transfers أو غيّر الاختيار لاسم البنك.`,
  mNoBank:(p)=>`${p.mid} — ${p.store} مفيش اسم بنك، والملف مضبوط إنه يحدد البنك بالاسم. ضيفه في شيت IPN Transfers أو غيّر الاختيار للسويفت.`,
  mNegative:(p)=>`${p.mid} — ${p.store} المبلغ المحوّل بالسالب (${p.amount}).`,
  mZero:(p)=>`${p.mid} — ${p.store} المبلغ المحوّل صفر واتشال من الملف.`,
  mPayout:(p)=>`${p.mid} — ${p.store} طريقة الصرف "${p.payout}" مش bankAccount. راجع الوجهة قبل الرفع.`,
  mBreakdownGap:(p)=>`${p.mid} — ${p.store}: عمليات شيت Breakdown ناقص رسوم الـ ACH بتطلع ${p.got} بينما Request Info طالب ${p.want} (فرق ${p.gap}).`,
  mFeeGap:(p)=>`${p.mid} — ${p.store}: المسوّى ناقص الرسوم بيطلع ${p.got} بينما المبلغ المحوّل مكتوب ${p.want} (فرق ${p.gap}). راجع أعمدة الرسوم في ${p.src}.`,
  mCountGap:(p)=>`${p.mid} — ${p.store}: شيت Request Info بيقول ${p.declared} عملية، وشيت Breakdown فيه ${p.actual}.`,
  mSplitEqual:(p)=>`${p.name} · ${p.acct} — ${p.total} فوق الحد، فهيتقسم على ${p.n} سجلات كل واحد ${p.each}.`,
  mSplitFill:(p)=>`${p.name} · ${p.acct} — ${p.total} فوق الحد، فهيتقسم على ${p.n} سجلات لنفس الحساب.`,
  mManyMids:(p)=>`${p.name} · ${p.acct} — حساب واحد بياخد ${p.n} MID (${p.mids}) في تحويلة واحدة.`,
  mMixedBanks:(p)=>`الدفعة دي فيها ${p.n} بنوك (${p.banks}) واختيار تحديد البنك بيتطبق على كل السطور. أكّد إن ملف واحد يصلح لهم كلهم، أو ارفع كل بنك لوحده.`,
  mTotalMismatch:(p)=>`الإجماليات مش متطابقة — المدخلات ${p.a}، ملف البنك ${p.b}، التوزيع ${p.c}. متر فعش.`,
  mTied:(p)=>`الإجماليات التلاتة متطابقة عند ${p.total} على ${p.records} سجل و ${p.mids} MID. مفيش سجل فوق ${p.cap}.`,
  mTiedTwoCaps:(p)=>`الإجماليات التلاتة متطابقة عند ${p.total} على ${p.records} سجل و ${p.mids} MID. مفيش سجل حساب فوق ${p.cap} ولا سجل محفظة فوق ${p.wcap}.`
}
};

let LANG = "en";
const L = () => I18N[LANG];
/* Look a key up in the current language. Functions get the params, plain strings pass through. */
function t(key, params){
  const v = L()[key];
  if(v === undefined) return key;
  return typeof v === "function" ? v(params||{}) : v;
}

/* ============ the transfer ledger ============
   Every upload is recorded the moment the files are read, keyed on the Transaction Id
   from each Breakdown sheet. That is what makes a repeat detectable: the same
   transaction reaching the tool twice is the shape of a payment about to go out twice.

   Two places keep it. Browser storage is automatic but lives on one machine and can be
   cleared; the ledger file is the durable copy and the one to put on a shared drive so
   the whole team checks against the same history.                                     */

const LEDGER_KEY = "kashier_ipn_splitter_ledger_v1";
const LEDGER_MAX = 500;          // batches kept; the oldest fall off beyond this
let   storageOK  = true;
const SESSION    = Math.random().toString(36).slice(2) + Date.now().toString(36);

function ledgerLoad(){
  try{
    const raw = localStorage.getItem(LEDGER_KEY);
    storageOK = true;
    if(!raw) return {batches:[]};
    const v = JSON.parse(raw);
    return (v && Array.isArray(v.batches)) ? v : {batches:[]};
  }catch(e){ storageOK = false; return {batches:[]}; }
}
function ledgerSave(){
  try{
    if(state.ledger.batches.length > LEDGER_MAX)
      state.ledger.batches = state.ledger.batches.slice(-LEDGER_MAX);
    localStorage.setItem(LEDGER_KEY, JSON.stringify(state.ledger));
    storageOK = true;
  }catch(e){ storageOK = false; }
}

/* A batch is identified by the set of transactions in it, not by file name — renaming a
   file or reordering the uploads must not make the same money look new. */
function batchKeyOf(ids){
  const sorted=[...new Set(ids)].sort();
  let h=5381;
  for(const id of sorted){ for(let i=0;i<id.length;i++) h=((h*33)^id.charCodeAt(i))>>>0; }
  return sorted.length+"-"+h.toString(36);
}

/* Every transaction id currently loaded, with every place it was found. The same id in
   two loaded files means the money is about to be counted twice in one upload. */
function loadedTx(){
  const out=new Map();
  for(const f of allSources())
    for(const r of f.rows)
      for(const id of (r.trxIds||[])){
        if(!out.has(id)) out.set(id,{mid:r.mid,store:r.store,sources:[]});
        out.get(id).sources.push(r.source);
      }
  return out;
}
/* Ids that turned up in more than one of the files loaded right now. */
function txSeenTwiceNow(){
  const dup=[];
  for(const [id,v] of loadedTx())
    if(new Set(v.sources).size>1) dup.push({id, files:[...new Set(v.sources)]});
  return dup;
}

/* Record what is loaded now, or refresh the pending entry if it is the same upload. */
function ledgerRecord(){
  const tx=loadedTx();
  if(!tx.size) return null;
  const ids=[...tx.keys()];
  const key=batchKeyOf(ids);
  const files=[...new Set(allSources().map(f=>f.name))];
  const mids=[...new Set([...tx.values()].map(v=>v.mid))];
  const totalP=state.totals[0];

  const existing=state.ledger.batches.find(b=>b.key===key);
  if(existing){
    // Loading the same set again inside the same session is just a re-render — the tool
    // rebuilds on every settings change. From a different session it is a real re-upload,
    // and that is reported by ledgerCheck rather than swallowed here.
    const sameSession = existing.session===SESSION;
    existing.files=files; existing.mids=mids; existing.totalP=totalP;
    existing.touched=new Date().toISOString();
    if(sameSession) existing.session=SESSION;
    ledgerSave();
    return existing;
  }
  // Building a manual list adds one transfer at a time, and each addition would otherwise
  // leave an intermediate batch behind. A still-undecided batch from this session whose
  // transactions are all present in the current one was such a step: drop it.
  const idSet=new Set(ids);
  state.ledger.batches = state.ledger.batches.filter(b =>
    !(b.session===SESSION && b.status==="pending" && !b.no && b.ids.length<ids.length
      && b.ids.every(id=>idSet.has(id))));

  const batch={
    key, ids, files, mids, totalP,
    n:ids.length,
    status:"pending",
    session:SESSION,
    seen:new Date().toISOString(),
    touched:new Date().toISOString(),
    marked:null
  };
  if(state.resend.length) batch.resend=[...new Set(state.resend.map(r=>r.why))].join(", ");
  state.ledger.batches.push(batch);
  ledgerSave();
  return batch;
}

/* Compare what is loaded against everything recorded before, the current batch included.
   Re-uploading the very same settlement is the commonest way money goes out twice, so it
   has to raise the alarm rather than quietly refresh a row. */
function ledgerCheck(currentKey){
  const tx=loadedTx();
  if(!tx.size) return [];
  const hits=[];
  for(const b of state.ledger.batches){
    if(b.key===currentKey){
      // The same set again: report it unless this session is the one that recorded it
      // and nothing has been decided about it yet.
      if(b.session===SESSION && b.status==="pending") continue;
      hits.push({batch:b, shared:b.ids.filter(id=>tx.has(id)), whole:true, self:true});
      continue;
    }
    const shared=b.ids.filter(id=>tx.has(id));
    if(shared.length) hits.push({batch:b, shared, whole:shared.length===b.ids.length});
  }
  return hits;
}

function setStatus(key,status){
  const b=state.ledger.batches.find(x=>x.key===key);
  if(!b) return;
  b.status=status;
  b.marked=new Date().toISOString();
  if(status==="transferred") state.done.add(key); else state.done.delete(key);
  ledgerSave();
  rebuild();
}
function forgetBatch(key){
  state.ledger.batches=state.ledger.batches.filter(b=>b.key!==key);
  Resend.forget(key);
  ledgerSave();
  rebuild();
}

/* ---- the durable copy ---- */
function ledgerExport(){
  const blob=new Blob([JSON.stringify({
    tool:"IPN Splitter", version:1,
    exported:new Date().toISOString(),
    batches:state.ledger.batches
  },null,1)],{type:"application/json"});
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=url; a.download=`IPN_ledger_${dateTag()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

/* Merging never drops history: a batch already known keeps the decided status. */
async function ledgerImport(file){
  const txt=await file.text();
  let data;
  try{ data=JSON.parse(txt); }catch(e){ return {ok:false,added:0,kept:0}; }
  if(!data || !Array.isArray(data.batches)) return {ok:false,added:0,kept:0};
  let added=0, kept=0;
  for(const inc of data.batches){
    if(!inc || !inc.key || !Array.isArray(inc.ids)) continue;
    const mine=state.ledger.batches.find(b=>b.key===inc.key);
    if(!mine){ state.ledger.batches.push(inc); added++; continue; }
    kept++;
    // A decided status beats a pending one whichever side it came from.
    if(mine.status==="pending" && inc.status && inc.status!=="pending"){
      mine.status=inc.status; mine.marked=inc.marked||mine.marked;
    }
  }
  state.ledger.batches.sort((a,b)=>String(a.seen).localeCompare(String(b.seen)));
  ledgerSave();
  rebuild();
  return {ok:true,added,kept};
}

/* ============ money: integer piastres end to end ============ */
const P = {
  from(v){
    if(v===null||v===undefined||v==="") return 0;
    if(typeof v==="string"){ v=v.replace(/,/g,"").replace(/EGP/ig,"").trim(); if(!v) return 0; }
    const n=Number(v); if(!isFinite(n)) return 0;
    return Math.round(n*100);
  },
  egp(p){ return p/100; },
  fmt(p){ return (p/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}); }
};

const normKey  = v => v==null ? "" : String(v).normalize("NFKC").replace(/[\s\-]/g,"").toUpperCase();
const normText = v => v==null ? "" : String(v).normalize("NFKC").replace(/\s+/g," ").trim();

const SWIFT_MAP = { "MISR":"BMISEGCXXXX", "BANQUE MISR":"BMISEGCXXXX" };

/* ============ the bank's own dropdown list ============
   Column E of the bank template is a dropdown fed from a hidden column I. Only these
   spellings are accepted, so the export's bank name is resolved to one of them and a
   name that cannot be resolved blocks the file rather than going up as typed.       */
const BANK_LIST = [
 "Abu Dhabi Commercial Bank Egypt","Abu Dhabi Islamic Bank - Egypt","Agricultural Bank of Egypt",
 "Ahli United Bank","Al Ahli Bank of Kuwait Egypt","alBaraka Bank Egypt","ALEXBANK",
 "Arab African International Bank","Arab Bank","Arab Banking Corporation Egypt",
 "Arab International Bank","Attijariwafa bank Egypt","BANK NXT","Banque Du Caire","Banque Misr",
 "Central Bank Of Egypt","Citi Bank Egypt","Commercial International Bank","Credit Agricole Egypt",
 "Egyptian Arab Land Bank","Egyptian Gulf Bank","Emirates NBD Egypt","Export Development Bank of Egypt",
 "Faisal Islamic Bank of Egypt","First Abu Dhabi Bank Misr","Housing And Development Bank",
 "HSBC Bank Egypt S.A.E","Industrial Development Bank","Mashreq Bank","MIDBank","National Bank of Egypt",
 "National Bank of Kuwait Egypt","Qatar National Bank S.A.E","Societe Arabe Internationale De Banque",
 "Suez Canal Bank","The United Bank"
];

/* A wallet number is an Egyptian mobile number. Excel drops the leading zero the moment
   the cell is numeric, so 1098833838 is repaired back to 01098833838 and flagged. */
function walletDigits(v){
  let s=String(v??"").replace(/\D/g,"");
  if(s.length===10 && s[0]==="1") s="0"+s;
  return s;
}
const WALLET_RE=/^01[0125]\d{8}$/;

/* Holder names differ in case and punctuation between exports; compare on the letters alone. */
const nameKey = s => String(s??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu,"");
/* Strip everything that varies between systems: case, spaces, punctuation, S.A.E suffixes. */
const bankKey = s => String(s??"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g,"");

/* Export spellings and bank abbreviations that differ from the dropdown wording. */
const BANK_ALIASES = {
  misr:"Banque Misr", bm:"Banque Misr",
  nbe:"National Bank of Egypt",
  cib:"Commercial International Bank", commercialinternationalbankegypt:"Commercial International Bank",
  enbd:"Emirates NBD Egypt", emiratesnationalbankofdubai:"Emirates NBD Egypt", emiratesnbd:"Emirates NBD Egypt",
  qnb:"Qatar National Bank S.A.E", qnbalahli:"Qatar National Bank S.A.E",
  qatarnationalbank:"Qatar National Bank S.A.E", qatarnationalbankalahli:"Qatar National Bank S.A.E",
  adib:"Abu Dhabi Islamic Bank - Egypt", abudhabiislamicbank:"Abu Dhabi Islamic Bank - Egypt",
  adcb:"Abu Dhabi Commercial Bank Egypt", abudhabicommercialbank:"Abu Dhabi Commercial Bank Egypt",
  fab:"First Abu Dhabi Bank Misr", firstabudhabibank:"First Abu Dhabi Bank Misr",
  firstabudhabibankegypt:"First Abu Dhabi Bank Misr",
  hsbc:"HSBC Bank Egypt S.A.E", hsbcbankegypt:"HSBC Bank Egypt S.A.E", hsbcegypt:"HSBC Bank Egypt S.A.E",
  saib:"Societe Arabe Internationale De Banque",
  hdb:"Housing And Development Bank", housingdevelopmentbank:"Housing And Development Bank",
  bdc:"Banque Du Caire", banqueducairo:"Banque Du Caire",
  aaib:"Arab African International Bank",
  alexbank:"ALEXBANK", bankofalexandria:"ALEXBANK", boa:"ALEXBANK",
  cae:"Credit Agricole Egypt", creditagricole:"Credit Agricole Egypt",
  edbe:"Export Development Bank of Egypt", exportdevelopmentbank:"Export Development Bank of Egypt",
  fibe:"Faisal Islamic Bank of Egypt", faisalislamicbank:"Faisal Islamic Bank of Egypt",
  nbk:"National Bank of Kuwait Egypt", nationalbankofkuwait:"National Bank of Kuwait Egypt",
  abk:"Al Ahli Bank of Kuwait Egypt", alahlibankofkuwait:"Al Ahli Bank of Kuwait Egypt",
  abc:"Arab Banking Corporation Egypt", arabbankingcorporation:"Arab Banking Corporation Egypt",
  aib:"Arab International Bank", aub:"Ahli United Bank",
  midb:"MIDBank", misrirandevelopmentbank:"MIDBank",
  scb:"Suez Canal Bank", idb:"Industrial Development Bank",
  ealb:"Egyptian Arab Land Bank", egb:"Egyptian Gulf Bank",
  abe:"Agricultural Bank of Egypt", pdac:"Agricultural Bank of Egypt",
  cbe:"Central Bank Of Egypt", mashreq:"Mashreq Bank",
  citi:"Citi Bank Egypt", citibank:"Citi Bank Egypt",
  attijariwafa:"Attijariwafa bank Egypt", attijariwafabank:"Attijariwafa bank Egypt",
  albaraka:"alBaraka Bank Egypt", baraka:"alBaraka Bank Egypt",
  nxt:"BANK NXT", bankaudi:"BANK NXT", audi:"BANK NXT", bankaudiegypt:"BANK NXT",
  unitedbank:"The United Bank", ub:"The United Bank", arabbank:"Arab Bank"
};

const BANK_BY_KEY = (()=>{ const m={}; for(const b of BANK_LIST) m[bankKey(b)]=b;
  for(const k in BANK_ALIASES) if(!(k in m)) m[k]=BANK_ALIASES[k]; return m; })();

/* Resolve a bank to the exact dropdown wording. Returns how it was matched so the
   preview can show whether the name was taken as-is or translated.                */
function matchBank(name, abbrev){
  const overrides=state.bankPicks;
  const nk=bankKey(name), ak=bankKey(abbrev);
  if(nk && overrides[nk]) return {name:overrides[nk], how:"chosen"};
  if(ak && overrides[ak]) return {name:overrides[ak], how:"chosen"};
  if(nk && BANK_BY_KEY[nk]) return {name:BANK_BY_KEY[nk], how:(BANK_BY_KEY[nk]===name?"exact":"mapped")};
  if(ak && BANK_BY_KEY[ak]) return {name:BANK_BY_KEY[ak], how:"mapped"};
  return {name:"", how:"none"};
}

const BANK_SHEET = "Instant Bulk Payment";
const IPN_HEADERS = ["BeneficiaryName","BeneficiaryAccount/IBANNumber","BeneficiaryCardNumber",
  "BeneficiaryWalletNumber","BeneficiaryAccountBank","BeneficiaryBankSwiftCode","TransferAmount","PaymentReason","Banks"];
const IPN_WIDTHS = [22.109375,30.109375,22.109375,23.33203125,22.33203125,23.6640625,51.44140625,24,22.6640625];

/* Split a total into records of at most cap. Sum of parts === total, to the piastre, either way. */
function splitAmount(totalP, capP, mode){
  if(totalP<=0) return [];
  if(capP<=0) return [totalP];
  if(mode==="fill"){
    const out=[]; let rem=totalP;
    while(rem>capP){ out.push(capP); rem-=capP; }
    out.push(rem);
    return out;
  }
  // "equal": fewest records that fit under the cap, total divided evenly between them.
  // Any leftover piastres go one each to the earliest records, so nothing is lost or invented.
  const n=Math.ceil(totalP/capP);
  const base=Math.floor(totalP/n), extra=totalP-base*n;
  return Array.from({length:n},(_,i)=>base+(i<extra?1:0));
}

/* ============ state ============ */
const state = { files:[], manual:[], resend:[], done:new Set(), typedNo:null, given:{}, ded:{}, dedResend:{}, dedP:0, fullP:0, tab:"ledger", dateTouched:false, bank:[], bd:[], checks:[], totals:[0,0,0], nameOverrides:{}, bankPicks:{},
                ledger:{batches:[]}, batch:null, repeats:[] };

/* ============ reading a workbook ============ */
const findSheet = (sheets,name) => sheets.find(s=>s.name.trim().toLowerCase()===name.toLowerCase());
async function rowsOf(sheet){
  const raw = await READER.objects(sheet,null);
  return raw.map(r=>{
    const o={};
    for(const k in r) o[normText(k).toLowerCase()] = r[k];
    return o;
  });
}

/* Exact header first, then a prefix match, so a renamed fee column still lands. */
function pickP(row, exact, prefix){
  if(exact in row && row[exact]!=null) return P.from(row[exact]);
  if(prefix){
    const k=Object.keys(row).find(k=>k.startsWith(prefix));
    if(k && row[k]!=null) return P.from(row[k]);
  }
  return 0;
}

async function readWorkbook(sheets, fileName){
  const ri = findSheet(sheets,"Request Info");
  if(!ri) throw new Error("noRequestInfo");

  // Bank name and SWIFT lookup from this file's own IPN Transfers sheet, keyed on account number
  const swiftBy = {}, bankBy = {};
  const ipn = findSheet(sheets,"IPN Transfers");
  if(ipn) for(const r of await rowsOf(ipn)){
    const a=normKey(r["beneficiaryaccount/ibannumber"]);
    const w=walletDigits(r["beneficiarywalletnumber"]);
    const s=normText(r["beneficiarybankswiftcode"]);
    const bk=normText(r["beneficiaryaccountbank"]);
    for(const k of [a, w?("W|"+w):""]){
      if(!k) continue;
      if(s)  swiftBy[k]=s;
      if(bk) bankBy[k]=bk;
    }
  }

  // transaction-level control total per MID, for the cross-check
  const trxBy = {}, trxCount = {}, trxIds = {};
  const bdSheet = findSheet(sheets,"Breakdown");
  if(bdSheet) for(const r of await rowsOf(bdSheet)){
    const m=normText(r["merchant id"]); if(!m) continue;
    trxBy[m]=(trxBy[m]||0)+P.from(r["transferred amount"]);
    trxCount[m]=(trxCount[m]||0)+1;
    const id=normText(r["transaction id"]);
    if(id) (trxIds[m] ||= []).push(id);
  }

  const out=[];
  for(const r of await rowsOf(ri)){
    const mid = normText(r["mid"]);
    const acctRaw = normText(r["account number"]);
    if(!mid && !acctRaw) continue;
    const acct = normKey(acctRaw);
    const abbrev = normText(r["bank abbreviation"]).toUpperCase();
    const bankName = bankBy[acct] || normText(r["bank name"]);
    const swift = swiftBy[acct] || SWIFT_MAP[abbrev] || SWIFT_MAP[bankName.toUpperCase()] || "";
    // A wallet payout carries a mobile number instead of an account; the export may put it
    // in its own column or reuse the account column.
    const payout = normText(r["payout method"]);
    const isWallet = /wallet/i.test(payout);
    const walletRaw = normText(r["wallet number"]) || normText(r["mobile number"])
                   || normText(r["mobile wallet"]) || normText(r["phone number"]) || acctRaw;
    const walletNo = isWallet ? walletDigits(walletRaw) : "";
    const walletSwift = isWallet ? (swiftBy["W|"+walletNo] || "") : "";
    out.push({
      mid, store:normText(r["store name"]), amountP:P.from(r["transferred amount"]),
      holder:normText(r["account holder name"]), acctRaw, acct,
      bankName, abbrev, swift, payout,
      isWallet, wallet:walletNo, walletRaw, walletSwift,
      source:fileName,
      grossP:    pickP(r,"amount"),
      settledP:  pickP(r,"settled amount","settled"),
      extraP:    pickP(r,"extra fees (instant settlement fees)","extra fee"),
      transferP: pickP(r,"transfer fees (ach)","transfer fee"),
      vatP:      pickP(r,"vat"),
      trxP: (mid in trxBy) ? trxBy[mid] : null,
      trxN: trxCount[mid] || 0,
      trxIds: trxIds[mid] || [],
      declaredN: r["count of trx"]!=null ? Number(r["count of trx"]) : null
    });
  }
  if(!out.length) throw new Error("noRows");
  return out;
}

/* Uploaded files plus anything typed by hand, in one list. */
function allSources(){
  // A resend goes out alone: whatever else is loaded waits until it is finished or cancelled.
  if(state.resend.length) return [Resend.file()];
  const list=state.files.filter(f=>f.ok);
  const m=(typeof manualFile==="function") ? manualFile() : null;
  return m ? list.concat([m]) : list;
}

/* ============ the build ============
   Checks are pushed as [level, messageKey, params] so they can be shown in either
   language without rebuilding. Money is compared in piastres throughout.          */
function rebuild(){
  const capP  = P.from(el("cap").value) || 300000000;
  const group = el("grouping").value;
  const splitMode = el("splitmode").value;
  const routing = el("routing").value;              // "bank" | "swift" | "both"
  const walletCapP = P.from(el("wcap").value) || capP;
  const walletSwiftCfg = normText(el("wswift").value).toUpperCase();
  const needSwift = routing==="swift" || routing==="both";
  const needBank  = routing==="bank"  || routing==="both";
  const checks=[];

  const sources = allSources();
  const rows = sources.flatMap(f=>f.rows);
  Deduct.tidy(rows);
  if(!rows.length){ state.fullP=state.dedP=0; state.bank=[]; state.bd=[]; state.checks=[]; state.totals=[0,0,0]; state.batch=null; state.repeats=[]; return render(); }

  // --- integrity: one account must belong to exactly one holder, one MID to one account
  const acctHolders={}, midAccts={};
  for(const r of rows){
    if(r.acct && !r.isWallet) (acctHolders[r.acct] ||= new Map()).set(nameKey(r.holder)||"(blank)", r.holder||"(blank)");
    if(r.mid)  (midAccts[r.mid]     ||= new Set()).add(r.isWallet ? r.wallet : (r.acctRaw||"(blank)"));
  }
  for(const a in acctHolders){
    if(acctHolders[a].size>1){
      checks.push(["block","mHolderConflict",{acct:a,names:[...acctHolders[a].values()].join(" / ")}]);
    }else{
      // Same person written differently between files - worth showing, not worth stopping for.
      const spellings=[...new Set(rows.filter(r=>r.acct===a&&!r.isWallet&&r.holder).map(r=>r.holder))];
      if(spellings.length>1)
        checks.push(["info","mHolderSpelling",{acct:a,n:spellings.length,names:spellings.join(" / "),used:spellings[0]}]);
    }
  }
  for(const m in midAccts) if(midAccts[m].size>1)
    checks.push(["block","mMidTwoAccounts",{mid:m,accts:[...midAccts[m]].join(" / ")}]);

  // The same amount to the same account twice is the shape a double payment takes.
  const seenAmt=new Map();
  for(const r of rows){
    const dest = r.isWallet ? "W|"+r.wallet : r.acct;
    if(!dest || r.amountP<=0 || r.root) continue;
    const k=dest+"|"+r.amountP;
    if(seenAmt.has(k)){
      const f=seenAmt.get(k);
      checks.push(["warn","mDuplicateAmount",{amount:P.fmt(r.amountP),acct:r.isWallet?r.wallet:r.acctRaw,
        midA:f.mid,srcA:f.source,midB:r.mid,srcB:r.source}]);
    } else seenAmt.set(k,r);
  }

  // Resolve every bank to the exact dropdown wording before anything is written.
  const unresolved=new Map();
  for(const r of rows){
    const m=matchBank(r.bankName, r.abbrev);
    r.bankCanon=m.name; r.bankHow=m.how;
    if(needBank && m.how==="none" && r.bankName) unresolved.set(bankKey(r.bankName), r.bankName);
  }
  for(const [k,label] of unresolved)
    checks.push(["pick","mBankUnknown",{label,n:BANK_LIST.length,pickKey:k}]);

  for(const r of rows){
    const who={mid:r.mid||"—",store:r.store||"—",src:r.source};
    if(r.isWallet){
      if(!r.wallet) checks.push(["block","mNoWallet",who]);
      else if(!WALLET_RE.test(r.wallet))
        checks.push(["block","mBadWallet",{...who,wallet:r.wallet}]);
      else if(walletDigits(r.walletRaw)!==String(r.walletRaw).replace(/\D/g,""))
        checks.push(["warn","mWalletZero",{...who,raw:r.walletRaw,fixed:r.wallet}]);
    }else{
      if(!r.acctRaw) checks.push(["block","mNoAccount",who]);
      if(needSwift && !r.swift) checks.push(["block","mNoSwift",who]);
    }
    if(r.isWallet){
      if(!r.walletSwift && !walletSwiftCfg) checks.push(["block","mNoWalletSwift",who]);
    }else if(needBank && !r.bankName) checks.push(["block","mNoBank",who]);
    if(r.amountP<0) checks.push(["block","mNegative",{...who,amount:P.fmt(r.amountP)}]);
    if(r.amountP===0) checks.push(["warn","mZero",who]);
    if(r.payout && !/^bank\s*account$/i.test(r.payout) && !r.isWallet)
      checks.push(["warn","mPayout",{...who,payout:r.payout}]);
    // The Breakdown sheet deducts the per-transaction fees but not the flat ACH fee,
    // which is charged once per request, so that fee is removed before comparing.
    if(r.trxP!==null){
      // Each transaction's fee is rounded to the piastre, so the sum can drift by about
      // a piastre per transaction. Only a gap wider than that is worth raising.
      const gap=Math.abs(r.trxP-r.transferP-r.amountP);
      const tol=Math.max(1, r.trxN||1);
      if(gap>tol)
        checks.push(["warn","mBreakdownGap",{...who,got:P.fmt(r.trxP-r.transferP),want:P.fmt(r.amountP),gap:P.fmt(gap)}]);
    }
    if(r.settledP>0){
      const net=r.settledP-r.extraP-r.transferP-r.vatP;
      if(net!==r.amountP)
        checks.push(["warn","mFeeGap",{...who,got:P.fmt(net),want:P.fmt(r.amountP),gap:P.fmt(Math.abs(net-r.amountP))}]);
    }
    if(r.declaredN!==null && r.trxN && r.declaredN!==r.trxN)
      checks.push(["warn","mCountGap",{...who,declared:r.declaredN,actual:r.trxN}]);
  }

  // The checks above read the files as they are. From here on the deductions are off,
  // so the bank file, the breakdown and the totals all carry the same net amount.
  // Amounts typed in the tables come first; the deductions are taken from those.
  const typed = Amounts.apply(rows);
  const live = Deduct.apply(typed).filter(r=>r.amountP>0);
  checks.push(...Amounts.checks(typed), ...Deduct.checks(typed));

  // --- bank records
  const groups=new Map();
  for(const r of live){
    const base = r.isWallet ? "W|"+r.wallet : r.acct;
    // Each resent transfer stays its own record.
    const key = r.root ? base+"||"+r.root : group==="account" ? base : base+"||"+r.mid;
    if(!groups.has(key)) groups.set(key,{acct:r.acct,holder:r.holder,acctRaw:r.acctRaw,swift:r.swift,
      isWallet:r.isWallet,wallet:r.wallet,walletSwift:r.walletSwift,
      bankName:r.bankName,bankCanon:r.bankCanon,bankHow:r.bankHow,totalP:0,rows:[],mids:new Set(),srcs:new Set(),
      root:r.root||"",tx:new Set(),byMid:new Map()});
    const g=groups.get(key);
    g.totalP+=r.amountP; g.rows.push(r); g.mids.add(r.mid); g.srcs.add(r.source);
    for(const id of (r.tx||r.trxIds||[])) g.tx.add(id);
    const m=g.byMid.get(r.mid)||{mid:r.mid,store:r.store,amountP:0}; m.amountP+=r.amountP; g.byMid.set(r.mid,m);
  }
  const bank=[];
  for(const g of groups.values()){
    const rowCapP = g.isWallet ? walletCapP : capP;
    const parts=Amounts.parts(g,rowCapP,splitMode), even=splitAmount(g.totalP,rowCapP,splitMode);
    const pinned=parts.join()!==even.join();
    const keyFor = g.isWallet ? "W|"+g.wallet : g.acct;
    const shownName = state.nameOverrides[keyFor] || g.holder;
    parts.forEach((amt,i)=>bank.push({
      name:shownName, holder:g.holder, acct:keyFor,
      isWallet:g.isWallet, wallet:g.isWallet?g.wallet:"",
      account:   g.isWallet ? "" : g.acctRaw,
      // A wallet is routed by SWIFT alone; column E stays empty whatever the setting says.
      swift:     g.isWallet ? (g.walletSwift || walletSwiftCfg)
                            : (needSwift ? g.swift : ""),
      bankName:  g.isWallet ? "" : (needBank ? g.bankCanon : ""),
      bankRaw:   g.bankName, bankHow:g.bankHow,
      amountP:amt,
      part:i+1, parts:parts.length, root:g.root, tx:[...g.tx], byMid:[...g.byMid.values()],
      swiftRaw:g.isWallet?g.walletSwift:g.swift, totalP:g.totalP, rows:g.rows, pinned, mids:[...g.mids], srcs:[...g.srcs]
    }));
    const label = g.isWallet ? g.wallet : g.acctRaw;
    const who2 = g.isWallet ? (shownName||g.wallet) : shownName;
    if(parts.length>1 && !pinned)
      checks.push(["info", splitMode==="equal"?"mSplitEqual":"mSplitFill",
        {name:who2,acct:label,total:P.fmt(g.totalP),n:parts.length,each:P.fmt(parts[0])}]);
    if(g.mids.size>1)
      checks.push(["info","mManyMids",{name:who2,acct:label,n:g.mids.size,mids:[...g.mids].join(", ")}]);
  }

  // --- finance breakdown, one line per MID, first-seen order
  const bdMap=new Map();
  for(const r of live){
    if(!bdMap.has(r.mid)) bdMap.set(r.mid,{mid:r.mid,store:r.store,amountP:0,n:0,rows:[]});
    const b=bdMap.get(r.mid); b.amountP+=r.amountP; b.n++; b.rows.push(r);
    if(!b.store) b.store=r.store;
  }
  const bd=[...bdMap.values()];

  // --- tie-out
  const tIn=live.reduce((s,r)=>s+r.amountP,0);
  state.fullP=rows.reduce((s,r)=>s+Math.max(0,r.amountP),0); state.dedP=live.reduce((s,r)=>s+r.dedP,0);
  const tBank=bank.reduce((s,r)=>s+r.amountP,0);
  const tBd=bd.reduce((s,r)=>s+r.amountP,0);
  if(!(tIn===tBank&&tBank===tBd))
    checks.push(["block","mTotalMismatch",{a:P.fmt(tIn),b:P.fmt(tBank),c:P.fmt(tBd)}]);

  const anyBlock = checks.some(c=>c[0]==="block"||c[0]==="pick");

  // One bank field applies to the whole file, so a batch spanning several banks is worth surfacing.
  const bankSet=new Map();
  for(const r of live) if(r.bankCanon||r.bankName) bankSet.set(bankKey(r.bankCanon||r.bankName), r.bankCanon||r.bankName);
  if(bankSet.size>1)
    checks.push(["warn","mMixedBanks",{n:bankSet.size,banks:[...bankSet.values()].join(", ")}]);

  if(!anyBlock){
    const anyWallet=bank.some(r=>r.isWallet);
    const twoCaps=anyWallet && walletCapP!==capP;
    checks.unshift(["pass", twoCaps?"mTiedTwoCaps":"mTied",
      {total:P.fmt(tIn),records:bank.length,mids:bd.length,cap:P.fmt(capP),wcap:P.fmt(walletCapP)}]);
  }

  Object.assign(state,{bank,bd,checks,totals:[tIn,tBank,tBd]});

  // --- the ledger: record this upload, then hold it against everything seen before
  const batch = ledgerRecord();
  state.batch = batch;
  if(batch) Resend.keep(batch, state.bank);
  for(const r of state.resend) checks.push(...Resend.checks(r));
  const repeats = batch ? ledgerCheck(batch.key) : [];
  state.repeats = repeats;

  const twiceNow = txSeenTwiceNow();
  if(twiceNow.length)
    checks.unshift(["block","mTxTwiceNow",{n:twiceNow.length,
      files:[...new Set(twiceNow.flatMap(d=>d.files))].join(", "),
      first:twiceNow.slice(0,3).map(d=>d.id).join(", "),
      more:Math.max(0,twiceNow.length-3)}]);

  for(const h of repeats){
    const b=h.batch;
    const when=(b.marked||b.seen||"").slice(0,10);
    const params={n:h.shared.length, when, files:(b.files||[]).join(", "),
                  first:h.shared.slice(0,3).join(", "), more:Math.max(0,h.shared.length-3),
                  total:P.fmt(b.totalP||0)};
    params.self = !!h.self;
    if(h.self && b.status==="transferred" && state.done.has(b.key))
      // Marked a moment ago, in this window: finished, not a mistake.
      checks.unshift(["pass","mDone",{}]);
    else if(b.status==="transferred")
      // Money has already gone out against these transactions. This one stops the file.
      checks.unshift(["block", h.self ? "mSamePaid" : "mRepeatPaid", params]);
    else if(b.status==="not")
      checks.unshift(["warn","mRepeatNot",params]);
    else
      checks.unshift(["warn", h.self ? "mSamePending" : "mRepeatPending", params]);
  }
  if(repeats.length){
    // The pass line is no longer the whole story once a repeat is on the table.
    const i=checks.findIndex(c=>c[0]==="pass" && c[1]!=="mDone");
    if(i>=0 && repeats.some(h=>h.batch.status==="transferred")) checks.splice(i,1);
    state.checks=checks;
  }
  if(!storageOK && state.files.some(f=>f.ok))
    checks.push(["info","mNoStorage",{}]);

  render();
}

/* ============ entering a transfer by hand ============
   A typed transfer becomes a row of exactly the same shape a settlement file produces,
   and is handed to the engine as one more loaded source. Nothing downstream knows the
   difference, so the cap, the splitting, the bank-name matching, the control totals and
   the ledger all apply to it unchanged.                                               */

const MANUAL_SRC = "manual entry";

/* Typed rows carry no Transaction Id, so one is derived from the destination, the amount
   and the transfer date. The same transfer typed twice on one day is then caught by the
   ledger exactly as a repeated file would be. */
function manualTxId(row){
  const dest = row.isWallet ? "W"+row.wallet : row.acct;
  return `MAN-${dest}-${row.amountP}-${(el("tdate").value||"").replace(/-/g,"")}`;
}

function manualRows(){
  return state.manual.map(m=>{
    const amountP = P.from(m.amount);
    const acctRaw = m.isWallet ? "" : normText(m.account);
    const wallet  = m.isWallet ? walletDigits(m.account) : "";
    const row = {
      mid: normText(m.mid), store: normText(m.store) || normText(m.name),
      amountP,
      holder: normText(m.name),
      acctRaw, acct: normKey(acctRaw),
      bankName: m.isWallet ? "" : normText(m.bank),
      abbrev: "",
      swift: "",
      payout: m.isWallet ? "wallet" : "bankAccount",
      isWallet: m.isWallet,
      wallet,
      walletRaw: m.account,
      walletSwift: m.isWallet ? normText(el("wswift").value).toUpperCase() : "",
      source: MANUAL_SRC,
      // A typed row has no Breakdown sheet, so the fee cross-checks have nothing to compare
      // against and must stay silent rather than invent a discrepancy.
      grossP:0, settledP:0, extraP:0, transferP:0, vatP:0,
      trxP:null, trxN:0, declaredN:null,
      trxIds:[], manual:true, src:m
    };
    row.trxIds=[manualTxId(row)];
    return row;
  }).filter(r=>r.amountP>0 && (r.isWallet ? r.wallet : r.acctRaw));
}

/* The typed rows are presented to the engine as one more file. */
function manualFile(){
  const rows=manualRows();
  if(!rows.length) return null;
  return {name:MANUAL_SRC, ok:true, manual:true, rows};
}

function manualAdd(){
  const isWallet = el("m-kind").value==="wallet";
  const entry={
    isWallet,
    name:    el("m-name").value.trim(),
    account: el("m-account").value.trim(),
    bank:    el("m-bank").value,
    amount:  el("m-amount").value.trim(),
    mid:     el("m-mid").value.trim(),
    store:   el("m-store").value.trim()
  };
  const problems=[];
  if(!entry.name) problems.push("mfName");
  if(!entry.account) problems.push(isWallet?"mfWallet":"mfAccount");
  if(isWallet && !WALLET_RE.test(walletDigits(entry.account))) problems.push("mfWalletBad");
  if(!isWallet && !entry.bank) problems.push("mfBank");
  if(P.from(entry.amount)<=0) problems.push("mfAmount");
  if(problems.length){ manualError(problems.map(k=>t(k)).join(" · ")); return; }

  manualError("");
  state.manual.push(entry);
  // Keep the bank and the kind, clear what changes per transfer.
  for(const id of ["m-name","m-account","m-amount","m-mid","m-store"]) el(id).value="";
  el("m-name").focus();
  renderManual(); rebuild();
}
function manualRemove(i){ state.manual.splice(i,1); renderManual(); rebuild(); }
function manualClear(){ state.manual=[]; renderManual(); rebuild(); }
function manualError(msg){
  const b=el("m-error");
  b.textContent=msg||"";
  b.style.display = msg ? "" : "none";
}

function renderManual(){
  const box=el("manual-list");
  el("m-bankwrap").style.display = el("m-kind").value==="wallet" ? "none" : "";
  el("m-account").placeholder = el("m-kind").value==="wallet" ? t("mfWalletPh") : t("mfAccountPh");
  if(!state.manual.length){ box.innerHTML=""; el("m-clear").style.display="none"; return; }
  el("m-clear").style.display="";
  const total=state.manual.reduce((s,m)=>s+P.from(m.amount),0);
  box.innerHTML=`<div class="tbl-wrap grid-ltr"><table><thead><tr>
      <th>${esc(t("mfName"))}</th><th>${esc(t("mfDest"))}</th><th>${esc(t("mfBank"))}</th>
      <th>${esc(t("hMid"))}</th><th style="text-align:right">${esc(t("hSum"))}</th><th></th></tr></thead><tbody>`
    + state.manual.map((m,i)=>`<tr>
        <td>${esc(m.name)}</td>
        <td class="m${m.isWallet?" wal":""}">${esc(m.account)}</td>
        <td>${m.isWallet?`<span class="blank">${esc(t("mfViaSwift"))}</span>`:esc(m.bank)}</td>
        <td class="m">${esc(m.mid)||`<span class="blank">—</span>`}</td>
        <td class="num">${P.fmt(P.from(m.amount))}</td>
        <td style="text-align:right"><button class="act del" data-i="${i}">${esc(t("btnForget"))}</button></td>
      </tr>`).join("")
    + `</tbody><tfoot><tr><td colspan="4">${esc(t("total"))}</td>
        <td class="num">${P.fmt(total)}</td><td></td></tr></tfoot></table></div>`;
  box.querySelectorAll(".act.del").forEach(b=>b.onclick=()=>manualRemove(+b.dataset.i));
}

/* ============ small helpers ============ */
const el = id => document.getElementById(id);
function esc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}

/* ============ theme and language ============ */
function applyTheme(mode){
  document.documentElement.setAttribute("data-theme",mode);
  el("themeLabel").textContent = t(mode==="dark"?"themeLight":"themeDark");
  el("iconSun").style.display  = mode==="dark" ? "" : "none";
  el("iconMoon").style.display = mode==="dark" ? "none" : "";
}
function currentTheme(){ return document.documentElement.getAttribute("data-theme")||"light"; }

/* The manual form's bank picker offers exactly the names the bank accepts. */
function fillBankPicker(){
  const sel=el("m-bank"), keep=sel.value;
  sel.innerHTML=`<option value="">${esc(t("pickPlaceholder"))}</option>`
    + BANK_LIST.map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join("");
  if(keep) sel.value=keep;
}

/* Fill every element carrying data-t with the string for the active language. */
function applyLang(lang){
  LANG = lang;
  const d = document.documentElement;
  d.setAttribute("lang",lang);
  d.setAttribute("dir",t("dir"));
  document.querySelectorAll("[data-t]").forEach(n=>{ n.textContent = t(n.dataset.t); });
  document.querySelectorAll("[data-ta]").forEach(n=>{ n.setAttribute("aria-label",t(n.dataset.ta)); });
  document.querySelectorAll("[data-tp]").forEach(n=>{ n.placeholder=t(n.dataset.tp); n.setAttribute("aria-label",t(n.dataset.tp)); });
  fillBankPicker();
  el("langLabel").textContent = t("otherLabel");
  el("langFull").textContent  = t("other");
  applyTheme(currentTheme());
  renderFiles();
  renderManual();
  rebuild();
}

/* ============ rendering ============ */
function render(){
  const [tIn,tBank,tBd]=state.totals;
  const okFiles=allSources();
  const mids=new Set(okFiles.flatMap(f=>f.rows.map(r=>r.mid)));

  el("t-in").textContent=P.fmt(tIn);
  el("t-bank").textContent=P.fmt(tBank);
  el("t-bd").textContent=P.fmt(tBd);
  el("s-in").textContent=tIn+state.dedP!==state.fullP ? t("amtSub",{full:P.fmt(state.fullP)}) : state.dedP ? t("dedSub",{full:P.fmt(state.fullP),ded:P.fmt(state.dedP)}) : t("subFiles",{f:okFiles.length,m:mids.size});
  el("s-bank").textContent=t("subRecords",{n:state.bank.length});
  el("s-bd").textContent=t("subLines",{n:state.bd.length});

  const hasBlock=state.checks.some(c=>c[0]==="block"||c[0]==="pick");
  const needsPick=state.checks.some(c=>c[0]==="pick");
  const proof=el("proof"), verdict=el("verdict");
  proof.className="proof"+(okFiles.length?"":" idle");
  const done=!!state.batch && state.batch.status==="transferred" && state.done.has(state.batch.key);
  if(!okFiles.length) verdict.textContent=t("vIdle");
  else if(needsPick){ proof.classList.add("out"); verdict.textContent=t("vPick"); }
  else if(hasBlock){ proof.classList.add("out"); verdict.textContent=t("vBlock"); }
  else{ proof.classList.add("tied"); verdict.textContent=t(done?"vDone":"vTied"); }

  syncNo();
  renderCurrent(okFiles.length);
  Resend.bar();
  el("ded-open").disabled=!okFiles.length||done;

  renderChecks();
  renderBank();
  renderBd();
  renderLog();
  renderLedger();
  renderSplitExample();

  const ready=state.bank.length>0 && !hasBlock && !done;
  el("dl-bank").disabled=!ready;
  el("dl-bd").disabled=!ready;
  el("fn-bank").textContent=ready?bankFileName():"—";
  el("fn-bd").textContent=ready?bdFileName():"—";
}

/* The batch on screen: its status, and the two buttons that decide it. */
function renderCurrent(any){
  const b=state.batch, st=b?b.status:"";
  el("cur-st").className="st "+(b?st:"not");
  el("cur-st").textContent=b?t({pending:"stPending",transferred:"stTransferred",not:"stNot"}[st]||"stPending"):"—";
  el("cur-info").textContent=b?`${P.fmt(b.totalP)} · ${t("trxN",{n:b.n})}`:"—";
  el("cur-yes").disabled=!b||st==="transferred";
  el("cur-no").disabled=!b||st==="not";
  el("new-batch").hidden=!any&&!state.files.length;
  resetNewBatch();
}
const PANES=["bank","bd","log","ledger"];
function showTab(id){
  state.tab=id;
  for(const p of PANES){ el("pane-"+p).hidden=p!==id; el("tab-"+p).setAttribute("aria-selected",String(p===id)); el("tab-"+p).tabIndex=p===id?0:-1; }
}

function renderChecks(){
  const c=el("checks");
  if(!state.checks.length){ c.innerHTML=""; return; }
  const order={block:0,pick:0,warn:1,pass:2,info:3};
  const label={block:"lvBlock",pick:"lvPick",warn:"lvWarn",info:"lvInfo",pass:"lvPass"};
  const line=([lvl,key,params])=>{
    const text=esc(t(key,params));
    if(lvl==="pick"){
      const opts=BANK_LIST.map(b=>`<option value="${esc(b)}">${esc(b)}</option>`).join("");
      return `<div class="chk pick"><span class="bar"></span><b>${esc(t(label.pick))}</b><span>${text}
        <select class="bankpick" data-key="${esc(params.pickKey)}"><option value="">${esc(t("pickPlaceholder"))}</option>${opts}</select></span></div>`;
    }
    return `<div class="chk ${lvl}"><span class="bar"></span><b>${esc(t(label[lvl]))}</b><span>${text}</span></div>`;
  };
  // What needs a person stays open; the rest folds into one line.
  const sorted=[...state.checks].sort((a,b)=>order[a[0]]-order[b[0]]);
  const quiet=c=>(c[0]==="info"||c[0]==="pass")&&c[1]!=="mResend"&&c[1]!=="mDed"&&c[1]!=="mAmt"&&c[1]!=="mDone", was=c.querySelector("details.notes"), open=!!was&&was.open;
  const notes=sorted.filter(quiet);
  c.innerHTML=sorted.filter(x=>!quiet(x)).map(line).join("")
    +(notes.length?`<details class="notes"${open?" open":""}><summary>${esc(t("notes",{n:notes.length}))}</summary>${notes.map(line).join("")}</details>`:"");
  c.querySelectorAll(".bankpick").forEach(sel=>sel.onchange=()=>{
    if(sel.value) state.bankPicks[sel.dataset.key]=sel.value;
    else delete state.bankPicks[sel.dataset.key];
    rebuild();
  });
}

function renderBank(){
  const pb=el("prev-bank");
  el("c-bank").textContent=state.bank.length||"";
  if(!state.bank.length){ pb.innerHTML=`<div class="empty">${esc(t("noRecords"))}</div>`; return; }
  const reason=esc(el("reason").value), blank=esc(t("empty"));
  const heads=["hName","hAcct","hCard","hWallet","hBank","hSwift","hAmount","hReason","hBanks"];
  pb.innerHTML=Amounts.note()+`<div class="tbl-wrap grid-ltr"><table><thead><tr><th>#</th>`
    + heads.map((h,i)=>`<th${i===6?' style="text-align:right"':''}>${esc(t(h))}</th>`).join("")
    + `<th></th></tr></thead><tbody>`
    + state.bank.map((r,i)=>{
        const cls=r.parts>1?("split"+(r.part===1?" split-first":"")):"";
        return `<tr class="${cls}"><td class="m">${i+1}</td>
          <td>${r.name?`<span class="nm" contenteditable="true" spellcheck="false" data-acct="${esc(r.acct)}">${esc(r.name)}</span>`
              :`<span class="blank">${blank}</span>`}${
            r.parts>1?`<span class="pill">${esc(t("partOf",{i:r.part,n:r.parts}))}</span>`:""}</td>
          <td${r.account?' class="m"':' class="blank"'}>${r.account?esc(r.account):blank}</td>
          <td class="blank">${blank}</td>
          <td${r.wallet?' class="m wal"':' class="blank"'}>${r.wallet?esc(r.wallet):blank}</td>
          <td${r.bankName?' class="m"':' class="blank"'}>${r.bankName?esc(r.bankName):blank}${
            r.bankName&&r.bankHow&&r.bankHow!=="exact"?`<span class="was">${esc(t("wasLabel",{raw:r.bankRaw}))}</span>`:""}</td>
          <td${r.swift?' class="m"':' class="blank"'}>${r.swift?esc(r.swift):blank}</td>
          <td class="num">${Amounts.cell(r,i)}</td>
          <td class="m">${reason}</td>
          <td class="blank">${blank}</td><td>${Deduct.button(r.mids)}</td></tr>`;
      }).join("")
    + `</tbody><tfoot><tr><td colspan="7">${esc(t("total"))}</td><td class="num">${P.fmt(state.totals[1])}</td><td></td><td></td><td></td></tr></tfoot></table></div>`;

  Deduct.wire(pb); Amounts.wire(pb,state.bank,"bank");
  pb.querySelectorAll(".nm").forEach(node=>{
    node.addEventListener("blur",()=>{
      const v=node.textContent.replace(/\s+/g," ").trim(), a=node.dataset.acct;
      const original=(state.bank.find(b=>b.acct===a)||{}).holder||"";
      if(v && v!==original) state.nameOverrides[a]=v; else delete state.nameOverrides[a];
      rebuild();
    });
    node.addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); node.blur(); } });
  });
}

function renderBd(){
  const pd=el("prev-bd");
  el("c-bd").textContent=state.bd.length||"";
  if(!state.bd.length){ pd.innerHTML=`<div class="empty">${esc(t("noRecords"))}</div>`; return; }
  pd.innerHTML=Amounts.note()+`<div class="tbl-wrap grid-ltr"><table><thead><tr>
      <th style="width:22%">${esc(t("hMid"))}</th><th>${esc(t("hStore"))}</th>
      <th style="text-align:right;width:22%">${esc(t("hSum"))}</th><th></th></tr></thead><tbody>`
    + state.bd.map((r,i)=>`<tr><td class="m">${esc(r.mid)}</td><td>${esc(r.store)}</td>
        <td class="num">${Amounts.cell(r,i)}</td><td>${Deduct.button([r.mid])}</td></tr>`).join("")
    + `</tbody><tfoot><tr><td colspan="2">${esc(t("total"))}</td><td class="num">${P.fmt(state.totals[2])}</td><td></td></tr></tfoot></table></div>`;
  Deduct.wire(pd); Amounts.wire(pd,state.bd,"bd");
}

/* Show what the current splitting method actually does to the biggest amount loaded. */
function renderSplitExample(){
  const box=el("eg-split");
  const capP=P.from(el("cap").value)||300000000;
  const mode=el("splitmode").value;
  const over=state.bank.filter(r=>r.parts>1&&!r.pinned);
  if(!over.length){ box.removeAttribute("dir"); box.textContent=t("egSplitNone"); return; }
  box.setAttribute("dir","ltr");
  const g=over.reduce((a,b)=>b.totalP>a.totalP?b:a);
  const rowCap=g.isWallet ? (P.from(el("wcap").value)||capP) : capP;
  const parts=splitAmount(g.totalP,rowCap,mode);
  box.textContent = mode==="equal"
    ? t("egSplit",{total:P.fmt(g.totalP),n:parts.length,each:P.fmt(parts[0])})
    : t("egSplitFill",{total:P.fmt(g.totalP),parts:parts.map(p=>P.fmt(p)).join(" + ")});
}

/* ============ daily request log ============
   One row per Request Info row, never aggregated: the log records requests, not
   beneficiaries, so the same MID appearing three times stays three lines.        */
const LOG_KEYS=["hMid","hStore","hCount","hGross","hSettled","hExtra","hTransfer","hVat","hTransferred","hDate","hAgent"];
const LOG_HEADERS_EN=["MID","Store Name","Count of TRX","Amount","Settled amount","Extra fee",
                      "Transfer fee","Vat","Transferred amount","Date","Agent"];

/* A resend is the same request, already logged once: it adds no row. An amount typed in
   the tables is not taken here: the log and the tracker keep the uploaded one. */
const logRows = () => Deduct.apply(allSources().flatMap(f=>f.rows)).filter(r=>!r.root);
function logDate(){
  const v=el("tdate").value;
  const d=v?new Date(v+"T00:00:00"):new Date();
  const dd=String(d.getDate()).padStart(2,"0"), mm=String(d.getMonth()+1).padStart(2,"0"), yy=d.getFullYear();
  const f=el("datefmt").value;
  return f==="dmy" ? `${dd}/${mm}/${yy}` : f==="iso" ? `${yy}-${mm}-${dd}` : `${mm}/${dd}/${yy}`;
}
/* Plain decimals, no thousand separators - a spreadsheet parses these as numbers. */
const plain = p => (p/100).toFixed(2);

function logTSV(){
  const agent=el("agent").value.trim(), date=logDate();
  const lines=logRows().map(r=>[
    r.mid, r.store, (r.declaredN==null?"":r.declaredN),
    plain(r.grossP), plain(r.settledP), plain(r.extraP),
    plain(r.transferP), plain(r.vatP), plain(r.amountP), date, agent
  ].join("\t"));
  // The sheet's own headers are English whichever language the interface is in.
  if(el("loghdr").checked) lines.unshift(LOG_HEADERS_EN.join("\t"));
  return lines.join("\n");
}

async function copyLog(){
  const text=logTSV(), btn=el("copy-log");
  let ok=true;
  try{ await navigator.clipboard.writeText(text); }
  catch(e){
    const ta=document.createElement("textarea");
    ta.value=text; ta.style.cssText="position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta); ta.focus(); ta.select();
    try{ ok=document.execCommand("copy"); }catch(_){ ok=false; }
    ta.remove();
  }
  btn.textContent = ok ? t("copied",{n:logRows().length}) : t("copyFail");
  btn.classList.toggle("done",ok);
  setTimeout(()=>{ btn.textContent=t("copyLog"); btn.classList.remove("done"); },2200);
}

function renderLog(){
  if(window.Tracker) Tracker.render();
  const rows=logRows(), box=el("prev-log");
  el("copy-log").disabled = rows.length===0;
  el("c-log").textContent=rows.length||"";
  el("fn-log").textContent = rows.length ? t("logCols",{n:rows.length}) : "—";
  if(!rows.length){ box.innerHTML=`<div class="empty">${esc(t("noRequests"))}</div>`; return; }
  const date=esc(logDate()), agent=esc(el("agent").value.trim());
  const sum=k=>rows.reduce((s,r)=>s+(r[k]||0),0);
  box.innerHTML=`<div class="tbl-wrap grid-ltr"><table><thead><tr>`
    + LOG_KEYS.map((k,i)=>`<th${i>=2&&i<=8?' style="text-align:right"':''}>${esc(t(k))}</th>`).join("")
    + `</tr></thead><tbody>`
    + rows.map(r=>`<tr>
        <td class="m">${esc(r.mid)}</td><td>${esc(r.store)}</td>
        <td class="num">${r.declaredN==null?"":r.declaredN}</td>
        <td class="num">${P.fmt(r.grossP)}</td><td class="num">${P.fmt(r.settledP)}</td>
        <td class="num">${P.fmt(r.extraP)}</td><td class="num">${P.fmt(r.transferP)}</td>
        <td class="num">${P.fmt(r.vatP)}</td><td class="num">${P.fmt(r.amountP)}</td>
        <td class="m">${date}</td><td>${agent}</td></tr>`).join("")
    + `</tbody><tfoot><tr><td colspan="3">${esc(t("total"))}</td>
        <td class="num">${P.fmt(sum("grossP"))}</td><td class="num">${P.fmt(sum("settledP"))}</td>
        <td class="num">${P.fmt(sum("extraP"))}</td><td class="num">${P.fmt(sum("transferP"))}</td>
        <td class="num">${P.fmt(sum("vatP"))}</td><td class="num">${P.fmt(sum("amountP"))}</td>
        <td></td><td></td></tr></tfoot></table></div>`;
}

/* ============ the ledger table ============
   A row leaves the list two weeks after it was recorded or decided. The ledger itself
   keeps its transaction ids, so an old payment uploaded again is still stopped, and
   the row it clashes with comes back on screen.                                      */
const SHOW_DAYS=14;
function ledgerShown(){
  const from=Date.now()-SHOW_DAYS*864e5, hit=new Set((state.repeats||[]).map(h=>h.batch.key));
  if(state.batch) hit.add(state.batch.key);
  return state.ledger.batches.filter(b=>hit.has(b.key) || !(Date.parse(b.marked||b.seen)<from));
}
function renderLedger(){
  const box=el("prev-ledger"), rows=ledgerShown().reverse();
  el("c-ledger").textContent = rows.length||"";
  if(!rows.length){ box.innerHTML=`<div class="empty">${esc(t("ledgerEmpty"))}</div>`; return; }

  const stLabel={pending:"stPending",transferred:"stTransferred",not:"stNot"};
  const hereKey=state.batch&&state.batch.key;
  box.innerHTML=`<div class="tbl-wrap"><table><thead><tr>
      <th>${esc(t("colWhen"))}</th><th>${esc(t("colBatch"))}</th><th>${esc(t("colFiles"))}</th>
      <th style="text-align:right">${esc(t("colTx"))}</th>
      <th style="text-align:right">${esc(t("colAmount"))}</th>
      <th>${esc(t("colStatus"))}</th><th></th></tr></thead><tbody>`
    + rows.map(b=>{
        const here=b.key===hereKey;
        const when=String(b.seen||"").slice(0,10);
        const files=(b.files||[]).join(", ");
        return `<tr class="${here?"here":""}">
          <td class="m">${esc(when)}${here?`<span class="hererow">${esc(t("thisUpload"))}</span>`:""}</td>
          <td class="m">${b.no?"B"+b.no:"—"}</td>
          <td><span class="fl" title="${esc(files)}">${esc(files)}</span></td>
          <td class="num">${b.n||0}</td>
          <td class="num">${P.fmt(b.totalP||0)}</td>
          <td><span class="st ${b.status}">${esc(t(stLabel[b.status]||"stPending"))}</span></td>
          <td><div class="acts">
            <button class="act go"  data-k="${esc(b.key)}" data-s="transferred" ${b.status==="transferred"?"disabled":""}>${esc(t("btnTransferred"))}</button>
            <button class="act no"  data-k="${esc(b.key)}" data-s="not"         ${b.status==="not"?"disabled":""}>${esc(t("btnNot"))}</button>
            <button class="act" data-k="${esc(b.key)}" data-s="resend">${esc(t("btnResend"))}</button>
            <button class="act del" data-k="${esc(b.key)}" data-s="forget">${esc(t("btnForget"))}</button>
          </div></td></tr>`;
      }).join("")
    + `</tbody></table></div>`;

  box.querySelectorAll(".act").forEach(btn=>btn.onclick=()=>{
    const k=btn.dataset.k, act=btn.dataset.s;
    if(act==="forget") forgetBatch(k); else if(act==="resend") Resend.open(k); else setStatus(k,act);
  });
}

/* ============ file names ============ */
const WORDS=["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten",
             "Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen","Twenty"];
function dateTag(){
  const v=el("tdate").value;
  const d=v?new Date(v+"T00:00:00"):new Date();
  const mo=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()];
  return `${String(d.getDate()).padStart(2,"0")}_${mo}_${d.getFullYear()}`;
}
/* ---- the batch number counts by itself ----
   A number is taken when the bank file is downloaded, and stays with that upload.
   The next upload of the same transfer date gets the next number; a new date starts
   at 1. Typing a number overrides it, and the count goes on from there.            */
const NO_MAX=99;
const noKey = () => state.batch ? state.batch.key : allSources().map(f=>f.id||f.name).join("|");
const taken = () => state.batch || state.given[noKey()];
function autoNo(){
  const day=el("tdate").value, mine=taken();
  if(mine && mine.no && mine.day===day) return mine.no;
  if(state.typedNo && state.typedNo.day===day) return state.typedNo.n;
  const used=state.ledger.batches.concat(Object.values(state.given)).filter(b=>b.no && b.day===day).map(b=>b.no);
  return Math.min(NO_MAX, Math.max(0,...used)+1);
}
function syncNo(){
  const box=el("batch");
  if(document.activeElement===box && box.value==="") return;      // being retyped
  const n=String(autoNo()); if(box.value!==n) box.value=n;
}
function typeNo(){
  const n=parseInt(el("batch").value,10);
  if(!(n>=1)) return;
  const day=el("tdate").value, no=Math.min(NO_MAX,n), mine=taken();
  if(mine && mine.no && mine.day===day){ mine.no=no; ledgerSave(); } else state.typedNo={day,n:no};
  render();
}
function takeNo(){
  const no=autoNo(), day=el("tdate").value;
  if(state.batch) Object.assign(state.batch,{no,day}); else state.given[noKey()]={no,day};
  state.typedNo=null; ledgerSave(); render();
}
function bankFileName(){
  const n=autoNo();
  return `B${n}_IPN_${dateTag()}_Batch_${WORDS[n]||n}.xlsx`;
}
function bdFileName(){
  const stores=[...new Set(state.bd.map(r=>r.store).filter(Boolean))];
  return stores.length===1 ? `${stores[0].replace(/[^\w\u0600-\u06FF]+/g,"_")}_BD.xlsx`
                           : `Instant_Settlement_BD_${dateTag()}.xlsx`;
}

/* ============ writing the bank file ============
   Built by hand rather than through a generic writer, so the package matches the
   template the bank issues: sheet named "Instant Bulk Payment", nine columns ending
   in "Banks", Calibri 11, text cells as Text (numFmtId 49), amount as #,##0.00,
   and the hidden bank list in column I feeding the dropdown on column E.          */
const CRC_T=(()=>{const tb=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;
  for(let k=0;k<8;k++)c=(c&1)?(0xEDB88320^(c>>>1)):(c>>>1);tb[i]=c>>>0;}return tb;})();
function crc32(u8){let c=0xFFFFFFFF;for(let i=0;i<u8.length;i++)c=CRC_T[(c^u8[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
const TE=new TextEncoder();
const xe=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
const colLetter=i=>String.fromCharCode(65+i);
function numText(p){ const n=p/100, s=String(n); return s.includes("e")?n.toFixed(2):s; }

function zipStore(entries){
  const now=new Date();
  const dt=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
  const tm=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
  const parts=[],cd=[];let off=0;
  for(const e of entries){
    const name=TE.encode(e.name),data=e.data,crc=crc32(data);
    const lh=new Uint8Array(30+name.length),lv=new DataView(lh.buffer);
    lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0,true);lv.setUint16(8,0,true);
    lv.setUint16(10,tm,true);lv.setUint16(12,dt,true);lv.setUint32(14,crc,true);
    lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);
    lv.setUint16(26,name.length,true);lv.setUint16(28,0,true);lh.set(name,30);
    parts.push(lh,data);
    const ch=new Uint8Array(46+name.length),cv=new DataView(ch.buffer);
    cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0,true);
    cv.setUint16(10,0,true);cv.setUint16(12,tm,true);cv.setUint16(14,dt,true);cv.setUint32(16,crc,true);
    cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);
    cv.setUint16(30,0,true);cv.setUint16(32,0,true);cv.setUint16(34,0,true);cv.setUint16(36,0,true);
    cv.setUint32(38,0,true);cv.setUint32(42,off,true);ch.set(name,46);
    cd.push(ch); off+=lh.length+data.length;
  }
  const cdSize=cd.reduce((s,c)=>s+c.length,0);
  const eo=new Uint8Array(22),ev=new DataView(eo.buffer);
  ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
  ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);
  ev.setUint32(12,cdSize,true);ev.setUint32(16,off,true);ev.setUint16(20,0,true);
  const all=[...parts,...cd,eo],total=all.reduce((s,a)=>s+a.length,0);
  const out=new Uint8Array(total);let p=0;
  for(const a of all){out.set(a,p);p+=a.length;}
  return out;
}

function buildBankWorkbook(records,reason){
  const SS=[],ix=new Map();
  const si=v=>{const k=String(v??"");if(ix.has(k))return ix.get(k);const i=SS.length;SS.push(k);ix.set(k,i);return i;};
  const withList=el("banklist").checked;

  // Column I holds the dropdown source, so the sheet may run past the payment rows.
  const lastRow=Math.max(records.length+1, withList?BANK_LIST.length+1:1);
  const rowsXml=[];
  for(let r=1;r<=lastRow;r++){
    let cells="";
    if(r===1){
      cells=IPN_HEADERS.map((h,i)=>`<c r="${colLetter(i)}1" s="1" t="s"><v>${si(h)}</v></c>`).join("");
    }else{
      const rec=records[r-2];
      if(rec){
        cells+=(rec.name   ?`<c r="A${r}" s="1" t="s"><v>${si(rec.name)}</v></c>`:"")
              +(rec.account?`<c r="B${r}" s="1" t="s"><v>${si(rec.account)}</v></c>`:"")
              // Text style keeps the leading zero on a mobile number.
              +(rec.wallet ?`<c r="D${r}" s="1" t="s"><v>${si(rec.wallet)}</v></c>`:"")
              +(rec.bankName?`<c r="E${r}" s="1" t="s"><v>${si(rec.bankName)}</v></c>`:"")
              +(rec.swift   ?`<c r="F${r}" s="1" t="s"><v>${si(rec.swift)}</v></c>`:"")
              +`<c r="G${r}" s="2"><v>${numText(rec.amountP)}</v></c>`
              +`<c r="H${r}" s="1" t="s"><v>${si(reason)}</v></c>`;
      }
      const bankAt=BANK_LIST[r-2];
      if(withList && bankAt) cells+=`<c r="I${r}" t="s"><v>${si(bankAt)}</v></c>`;
    }
    if(cells) rowsXml.push(`<row r="${r}" spans="1:9">${cells}</row>`);
  }

  const cols=IPN_WIDTHS.map((w,i)=>
    `<col min="${i+1}" max="${i+1}" width="${w}" style="1"${i===8?' hidden="1"':''} customWidth="1"/>`).join("")
    +'<col min="10" max="16384" width="8.77734375" style="1"/>';

  const dv = withList
    ? `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="E2:E${Math.max(lastRow,316)}"><formula1>$I$2:$I$${BANK_LIST.length+1}</formula1></dataValidation></dataValidations>`
    : "";

  const sheet='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
    +'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    +`<dimension ref="A1:I${lastRow}"/>`
    +'<sheetViews><sheetView tabSelected="1" workbookViewId="0"><selection activeCell="A1" sqref="A1"/></sheetView></sheetViews>'
    +'<sheetFormatPr defaultColWidth="8.77734375" defaultRowHeight="14.4"/>'
    +`<cols>${cols}</cols><sheetData>${rowsXml.join("")}</sheetData>${dv}`
    +'<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';

  const shared='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +`<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${SS.length}" uniqueCount="${SS.length}">`
    +SS.map(s=>`<si><t xml:space="preserve">${xe(s)}</t></si>`).join("")+'</sst>';

  const styles='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    +'<fonts count="1"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts>'
    +'<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    +'<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    +'<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    +'<cellXfs count="3">'
    +'<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    +'<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    +'<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
    +'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
    +'<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>';

  const workbook='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
    +'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    +'<workbookPr/><bookViews><workbookView windowWidth="23256" windowHeight="12456"/></bookViews>'
    +`<sheets><sheet name="${xe(BANK_SHEET)}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029"/></workbook>`;

  const ct='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    +'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    +'<Default Extension="xml" ContentType="application/xml"/>'
    +'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    +'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
    +'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    +'<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
    +'</Types>';

  const rels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    +'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';

  const wbRels='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
    +'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    +'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
    +'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
    +'<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>';

  return zipStore([
    {name:"[Content_Types].xml",       data:TE.encode(ct)},
    {name:"_rels/.rels",               data:TE.encode(rels)},
    {name:"xl/workbook.xml",           data:TE.encode(workbook)},
    {name:"xl/_rels/workbook.xml.rels",data:TE.encode(wbRels)},
    {name:"xl/styles.xml",             data:TE.encode(styles)},
    {name:"xl/sharedStrings.xml",      data:TE.encode(shared)},
    {name:"xl/worksheets/sheet1.xml",  data:TE.encode(sheet)},
  ]);
}

function saveBytes(bytes,name){
  const url=URL.createObjectURL(new Blob([bytes],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
  const a=document.createElement("a");
  a.href=url; a.download=name; document.body.appendChild(a); a.click();
  a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function downloadBank(){
  saveBytes(buildBankWorkbook(state.bank,el("reason").value), bankFileName());
  takeNo();
  if(state.resend.length && window.KFO && KFO.log)
    KFO.log("Resend", state.resend.map(r=>`${r.why} · ${r.name} · ${P.fmt(r.amountP)}`).join(" | "));
}

/* ============ starting the next batch ============ */
let newSure=false;
function resetNewBatch(){ newSure=false; el("new-batch").textContent=t("newBatch"); }
function startNewBatch(){
  // After a resend, files that were waiting come back.
  if(state.resend.length && state.files.length){ state.resend=[]; state.typedNo=null; rebuild(); return; }
  const left=window.Tracker ? Tracker.left() : 0;
  if(left && !newSure){ newSure=true; el("new-batch").textContent=t("newBatchSure",{n:left}); return; }
  Object.assign(state,{files:[],manual:[],resend:[],ded:{},dedResend:{},nameOverrides:{},typedNo:null});
  if(window.Tracker) Tracker.clear();
  renderFiles(); renderManual(); showTab("ledger"); rebuild();
}

/* ============ writing the breakdown ============ */
function sheetFrom(cells,widths){
  const ws={}; let maxR=0,maxC=0;
  for(const {r,c,cell} of cells){ ws[XLSX.utils.encode_cell({r,c})]=cell; if(r>maxR)maxR=r; if(c>maxC)maxC=c; }
  ws["!ref"]=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:maxR,c:maxC}});
  if(widths) ws["!cols"]=widths.map(w=>({wch:w}));
  return ws;
}
function downloadBd(){
  // The breakdown goes to Finance as an English sheet whatever the interface language.
  const cells=["MID","Store Name","Amount"].map((h,c)=>({r:0,c,cell:{t:"s",v:h}}));
  state.bd.forEach((rec,i)=>{
    const r=i+1;
    cells.push({r,c:0,cell:{t:"s",v:rec.mid}});
    cells.push({r,c:1,cell:{t:"s",v:rec.store}});
    cells.push({r,c:2,cell:{t:"n",v:P.egp(rec.amountP),z:"#,##0.00"}});
  });
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,sheetFrom(cells,[20,22,16]),"Sheet1");
  XLSX.writeFile(wb,bdFileName());
}

/* ============ file intake ============ */
const MAX_FILES=15;
let fileSeq=0, reading=Promise.resolve();
const slot=UP.slot(el("drop"),{
  title:()=>t("dropBig"), sub:()=>t("dropSmall"), input:el("picker"), listId:"filelist",
  onFiles:addFiles,
  onRemove:id=>{ state.files=state.files.filter(f=>f.id!==id); renderFiles(); rebuild(); }
});
/* One batch after the other: a second copy dropped while the first is still being read must be caught. */
function addFiles(list){
  const incoming=[...list].filter(f=>/\.xlsx?$/i.test(f.name));
  if(!incoming.length) return;
  // Left open overnight: a fresh start uses today's date unless one was chosen.
  if(!state.dateTouched && !allSources().length) setToday();
  slot.queue(incoming);
  return reading=reading.then(()=>readBatch(incoming));
}
/* The same bytes, not only the same name and size: two exports can share both. */
async function sameFile(a,b){
  if(!b || a.name!==b.name || a.size!==b.size) return false;
  try{
    const [x,y]=(await Promise.all([a.arrayBuffer(),b.arrayBuffer()])).map(v=>new Uint8Array(v));
    return x.every((v,i)=>v===y[i]);
  }catch(e){ return true; }
}
async function readBatch(incoming){
  const keep=(f,x)=>state.files.push({id:++fileSeq,name:f.name,size:f.size,file:f,rows:[],...x});
  for(const f of incoming){
    if(!slot.waiting(f)) continue;
    let bad = state.files.length>=MAX_FILES ? {ok:false,size:null,errKey:"errTooMany",errParams:{n:MAX_FILES}}
      : null;
    for(const x of state.files) if(!bad && await sameFile(f,x.file)) bad={ok:false,errKey:"errDuplicate"};
    if(bad){ slot.drop(f); keep(f,bad); continue; }
    try{
      const {sheets}=await slot.read(f,{as:"aoan"});
      keep(f,{ok:true,rows:await readWorkbook(sheets,f.name)});
    }catch(e){
      slot.drop(f);
      if(e.code==="cancelled") continue;
      keep(f,{ok:false,...(e.message==="noRequestInfo" ? {errKey:"errNoRequestInfo"}
        : e.message==="noRows" ? {errKey:"errNoRows"} : {error:e})});
    }
  }
  renderFiles(); showTab("bank"); rebuild();
  if(window.Tracker) Tracker.onUpload();
}
function renderFiles(){
  slot.paint(state.files.map(f=>({id:f.id,name:f.name,size:f.size,file:f.file,
    err:f.ok ? "" : f.errKey ? t(f.errKey,f.errParams) : UP.why(f.error),
    note:f.ok ? t("fileMids",{n:f.rows.length,total:P.fmt(f.rows.reduce((s,r)=>s+r.amountP,0))}) : ""})));
}

/* ============ wiring ============ */
["cap","wcap","wswift","grouping","splitmode","routing","banklist","reason","tdate"].forEach(id=>{
  el(id).addEventListener("change",rebuild);
});
["cap","wcap"].forEach(id=>el(id).addEventListener("blur",e=>{
  const p=P.from(e.target.value); e.target.value=p?P.fmt(p):"3,000,000.00"; rebuild();
}));
el("reason").addEventListener("input",render);
el("tdate").addEventListener("change",()=>{ state.dateTouched=true; });
el("batch").addEventListener("input",typeNo);
el("batch").addEventListener("blur",render);
el("cur-yes").onclick=()=>state.batch&&setStatus(state.batch.key,"transferred");
el("cur-no").onclick=()=>state.batch&&setStatus(state.batch.key,"not");
el("new-batch").onclick=startNewBatch;
el("m-open").onclick=()=>{ const m=el("manual"); m.hidden=!m.hidden; el("m-open").setAttribute("aria-expanded",String(!m.hidden)); if(!m.hidden) el("m-name").focus(); };
PANES.forEach(p=>{
  el("tab-"+p).onclick=()=>showTab(p);
  el("tab-"+p).addEventListener("keydown",e=>{
    const step={ArrowRight:1,ArrowLeft:-1}[e.key]; if(!step) return;
    const dir=document.documentElement.dir==="rtl"?-step:step, n=PANES[(PANES.indexOf(p)+dir+PANES.length)%PANES.length];
    showTab(n); el("tab-"+n).focus();
  });
});
/* A dialog closes with its ×, Esc, the phone's back button, or a press outside it. */
function wireDialog(d,x){ x.onclick=()=>d.close(); d.addEventListener("click",e=>{ if(e.target===d) d.close(); }); }
el("rulesBtn").onclick=()=>el("rules").showModal();
wireDialog(el("rules"),el("rules-x"));
["agent","datefmt","loghdr"].forEach(id=>{
  el(id).addEventListener("change",renderLog);
  el(id).addEventListener("input",renderLog);
});
el("dl-bank").onclick=downloadBank;
el("dl-bd").onclick=downloadBd;
el("copy-log").onclick=copyLog;
el("m-add").onclick=manualAdd;
el("m-clear").onclick=manualClear;
el("m-kind").addEventListener("change",()=>{ renderManual(); manualError(""); });
["m-name","m-account","m-amount","m-mid","m-store"].forEach(id=>
  el(id).addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); manualAdd(); } }));
el("wswift").addEventListener("input",rebuild);

el("ledger-save").onclick=ledgerExport;
el("ledger-load").onclick=()=>el("ledger-file").click();
el("ledger-file").onchange=async e=>{
  const f=e.target.files[0]; e.target.value="";
  if(!f) return;
  const btn=el("ledger-load"), was=btn.textContent;
  const r=await ledgerImport(f);
  btn.textContent = r.ok ? t("ledgerImported",r) : t("ledgerImportBad");
  setTimeout(()=>{ btn.textContent=t("ledgerLoadFile"); },2600);
};
el("themeBtn").onclick=()=>applyTheme(currentTheme()==="dark"?"light":"dark");
el("langBtn").onclick=()=>applyLang(LANG==="en"?"ar":"en");

function setToday(){
  const d=new Date();
  el("tdate").value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
/* Called by js/resend.js once it is there. */
function start(){
  state.ledger=ledgerLoad();
  setToday(); showTab("ledger");
  // The portal's own theme from the first paint, so the page does not flash light first.
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(window.KFO && KFO.effectiveTheme ? KFO.effectiveTheme() : prefersDark?"dark":"light");
  applyLang("en");
}
