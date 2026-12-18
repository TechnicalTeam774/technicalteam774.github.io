/* Kashier Financial Ops — the portal's Arabic and English text.
   Moved out of portal.js unchanged, so portal.js stays under 135 KB.
   Load after kit.js and before portal.js. */
KFO.addDict('ar', {
  g_h: 'كل أدوات العمليات المالية في لوحة واحدة', g_p: 'مطابقات بنك مصر والمحافظ، التسويات والتحويلات، وسجل لكل اللي اتعمل — للناس اللي صاحب البوابة ضافهم.',
  g_1: 'دخول بحساب Google للي صاحب البوابة ضافهم بس', g_2: 'كل عملية بتتسجل باسم اللي عملها', g_3: 'نسخ احتياطية تلقائية للداتا',
  g_eyebrow: 'تسجيل الدخول', g_title: 'ادخل بحساب Google', g_only: 'للناس اللي صاحب البوابة ضافهم بس', g_btn: 'الدخول بحساب Google',
  g_note: 'بيانات الأدوات بتتحفظ في متصفحك وفي داتابيز الفريق، وشيت الفريق نسخة احتياطية — مش على GitHub.', g_busy: 'بيدخل…',
  save: 'حفظ', newtab: 'تبويب جديد', quick: 'الأكثر استخدامًا', quick_hint: '— النجمة بتثبّت الأداة هنا',
  g_recon: 'المطابقات', g_pay: 'التسويات والتحويلات', g_rec: 'السجلات', recent: 'آخر النشاط', all: 'الكل', loading: 'جارٍ التحميل…',
  tool: 'الأداة', user: 'المستخدم', from: 'من', to: 'إلى', find: 'بحث', more: 'عرض المزيد',
  b_help: 'النسخة الاحتياطية بتشيل داتا أدوات البوابة بس المحفوظة في المتصفح ده (localStorage)، ومبتلمسش داتا أي أبلكيشن تاني على نفس الموقع. بتتعمل تلقائي أول مرة تدخل كل يوم. مكتبة كشوف Flags Check محفوظة جوه الأداة نفسها.',
  b_now: 'نسخة احتياطية دلوقتي', b_cloud: 'رفع نسخة لشيت الفريق', b_arc: 'أرشفة الكشوف والفلاجز في Drive', b_file: 'استرجاع من ملف', b_db: 'استرجاع من الداتابيز',
  s_team: 'شيت الفريق (نسخة احتياطية)', s_team_help: 'الداتابيز هي الأصل. الشيت نسخة احتياطية بيكتبها المالك أو الأدمن من الداتابيز: السجل والصلاحيات وداتا الأدوات. باقي الفريق مش محتاج يتشير معاه.', s_imp: 'نقل من الشيت للداتابيز (مرة واحدة)', s_imp_help: 'بينقل تاب Access وكل سطور Activity القديمة من شيت الفريق للداتابيز. ينفع يتعاد: اللي موجود بيتحدّث، ومفيش سطر بيتكرر.', s_imp_btn: 'انقل دلوقتي',
  s_sheet: 'لينك الشيت أو الـ ID', s_new: 'عمل شيت جديد في الـ Drive', s_link: 'نسخ لينك الفريق', s_google: 'الدخول', s_domain: 'الدومين المسموح', s_out: 'تسجيل الخروج',
  v_overview: 'الرئيسية', v_activity: 'سجل النشاط', v_backups: 'النسخ الاحتياطية', v_settings: 'الإعدادات', v_access: 'الصلاحيات', v_flags: 'الفلاجز',
  x_add: 'إضافة شخص', x_edit: 'تعديل', x_email: 'الإيميل', x_name: 'الاسم', x_role: 'الدور', x_tools: 'الأدوات اللي يفتحها', x_new: 'جديد', x_reload: 'تحديث', x_canadd: 'يقدر يضيف أشخاص (للأدمن والمحرر)', x_invite: 'ابعتله إيميل بالدور والأدوات ولينك البوابة'
});
KFO.addDict('en', {
  g_h: 'Every Financial Ops tool on one dashboard', g_p: 'Banque Misr and wallet reconciliations, settlements and transfers, and a record of everything done — for the people the owner added.',
  g_1: 'Google sign-in, for the people the owner added', g_2: 'Every change is recorded under who made it', g_3: 'Automatic daily backups',
  g_eyebrow: 'Sign in', g_title: 'Sign in with Google', g_only: 'For the people the portal owner added', g_btn: 'Sign in with Google',
  g_note: 'Tool data is kept in your browser and in the team database, with the team sheet as a backup copy — never on GitHub.', g_busy: 'Signing in…',
  save: 'Save', newtab: 'New tab', quick: 'Most used', quick_hint: '— the star pins a tool here',
  g_recon: 'Reconciliation', g_pay: 'Settlements & transfers', g_rec: 'Records', recent: 'Latest activity', all: 'All', loading: 'Loading…',
  tool: 'Tool', user: 'User', from: 'From', to: 'To', find: 'Search', more: 'Show more',
  b_help: 'A backup holds the suite tools’ data saved in this browser (localStorage) and never touches other apps on this site. One is taken automatically on your first visit each day. Flags Check keeps its statement library inside the tool itself.',
  b_now: 'Back up now', b_cloud: 'Upload a backup to the team sheet', b_arc: 'Archive statements and flags to Drive', b_file: 'Restore from file', b_db: 'Restore from the database',
  s_team: 'Team sheet (backup copy)', s_team_help: 'The database is the source. The sheet is a backup copy the owner or an admin writes from it: the log, the access list and the tools’ data. The rest of the team does not need it shared.', s_imp: 'Move from the sheet to the database (once)', s_imp_help: 'Moves the Access tab and every old Activity line from the team sheet into the database. Safe to run again: existing people are updated, no line is doubled.', s_imp_btn: 'Move now',
  s_sheet: 'Sheet link or ID', s_new: 'Create a new sheet in my Drive', s_link: 'Copy team link', s_google: 'Sign-in', s_domain: 'Allowed domain', s_out: 'Sign out',
  v_access: 'Access', x_add: 'Add a person', x_edit: 'Edit', x_email: 'Email', x_name: 'Name', x_role: 'Role', x_tools: 'Tools they can open', x_new: 'New', x_reload: 'Refresh', x_canadd: 'Can add people (Admin and Editor)', x_invite: 'Email them the role, tools and portal link',
  v_overview: 'Overview', v_activity: 'Activity log', v_backups: 'Backups', v_settings: 'Settings', v_flags: 'Flags'
});
