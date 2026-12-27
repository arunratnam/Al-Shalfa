/*
 * Arabic for EZ Staff. The screens are written in English; when Arabic is chosen, this file translates the text on
 * screen as it is drawn (right-to-left layout). Data people type (names, notes) and the PDF forms stay as they are.
 * To add a translation, add "English text": "Arabic text" to AR below.
 */
(function () {
  "use strict";

  var AR = {
    // 8.10 customer portal
    "Your goods with us": "بضاعتك لدينا", "Order goods out": "طلب إخراج بضاعة", "Choose from your stock": "اختر من مخزونك", "Send goods to us": "إرسال بضاعة إلينا", "Tell us what is coming": "أخبرنا بما سيصل", "Open orders": "الطلبات المفتوحة", "Latest IN and OUT": "آخر الوارد والصادر", "IN / OUT": "وارد / صادر", "Orders": "الطلبات", "Expired or expiring within 30 days": "منتهية أو تنتهي خلال 30 يومًا", "Search item or code": "ابحث عن صنف أو رمز", "No goods in stock now": "لا توجد بضاعة في المخزون الآن", "Goods we received from you and goods that left.": "البضاعة التي استلمناها منك والتي خرجت.", "Search note number or date": "ابحث برقم السند أو التاريخ", "being checked": "قيد المراجعة", "Sent to us": "أُرسل إلينا", "Accepted": "مقبول", "Being prepared": "قيد التجهيز", "Being checked": "قيد المراجعة", "Ready": "جاهز", "Finished": "منتهٍ", "Not accepted": "غير مقبول", "Sent": "أُرسل", "Preparing": "التجهيز", "Checking": "المراجعة", "What is coming": "ما الذي سيصل", "Date and time": "التاريخ والوقت", "Who takes the goods": "من يستلم البضاعة", "Who brings the goods": "من يحضر البضاعة", "🚚 We collect": "🚚 نحن نستلم", "📍 Deliver to us": "📍 التوصيل إلينا", "🚚 We bring them": "🚚 نحن نحضرها", "📍 Please collect from us": "📍 نرجو الاستلام منا", "Driver or contact person": "السائق أو الشخص المسؤول", "Your reference (optional)": "مرجعك (اختياري)", "Send order": "إرسال الطلب", "✅ Send": "✅ إرسال", "Send this order?": "إرسال هذا الطلب؟", "Tell us about these goods?": "إبلاغنا بهذه البضاعة؟", "+ Add another item": "+ إضافة صنف آخر", "Item name": "اسم الصنف", "CBM (optional)": "CBM (اختياري)", "Choose the warehouse first.": "اختر المستودع أولاً.", "Choose the warehouse.": "اختر المستودع.", "Choose at least one item from your stock.": "اختر صنفًا واحدًا على الأقل من مخزونك.", "Write what is coming.": "اكتب ما الذي سيصل.", "Write the name and quantity of each item.": "اكتب اسم وكمية كل صنف.", "Choose the date and time.": "اختر التاريخ والوقت.", "Write the address.": "اكتب العنوان.", "available": "متاح", "Expired – please call us": "منتهي – اتصل بنا", "Cancel this order": "إلغاء هذا الطلب", "Cancel this order?": "إلغاء هذا الطلب؟", "Yes, cancel it": "نعم، ألغِه", "To change this order, please call us.": "لتغيير هذا الطلب، اتصل بنا.", "Your company": "شركتك", "CR number": "رقم السجل التجاري", "Something wrong? Please tell our office.": "هل يوجد خطأ؟ أخبر مكتبنا.", "Your login": "حسابك", "Goods out": "إخراج بضاعة", "Goods to us": "بضاعة إلينا", "We collect": "نحن نستلم", "We bring them": "نحن نحضرها", "Deliver to us": "التوصيل إلينا", "Please collect from us": "نرجو الاستلام منا", "Your reference": "مرجعك", "Ordered by": "طلب بواسطة", "No orders yet": "لا توجد طلبات بعد", "No goods available to order now": "لا توجد بضاعة متاحة للطلب الآن", "Our office changed the quantities.": "غيّر مكتبنا الكميات.", "Your goods in our warehouses now": "بضاعتك في مستودعاتنا الآن", "Customer orders": "طلبات العملاء", "For me": "لي", "Customer logins": "حسابات العملاء",
    "Job order missing": "رقم أمر العمل ناقص",
    "– this customer is charged by job order.": "– هذا العميل يُحاسب حسب أمر العمل.",
    "⚠ This customer is charged by job order. Choose it, or ask the office to open it.": "⚠ هذا العميل يُحاسب حسب أمر العمل. اختره أو اطلب من المكتب فتحه.",
    "Job orders": "أوامر العمل",
    "+ Open job order": "+ فتح أمر عمل",
    "Goods without job order": "بضائع بدون أمر عمل",
    "+ Report a problem": "+ الإبلاغ عن مشكلة", "Report a problem": "الإبلاغ عن مشكلة", "Report a problem, follow it until it is fixed and checked": "أبلغ عن مشكلة وتابعها حتى إصلاحها والتأكد منها", "What kind": "النوع", "Short title": "عنوان قصير", "How urgent": "مدى الاستعجال", "🚨 Urgent – stops work / unsafe": "🚨 عاجل – يوقف العمل / غير آمن", "Send report": "إرسال البلاغ", "👷 Assign": "👷 تعيين", "▶ Start work": "▶ بدء العمل", "✅ Mark as fixed": "✅ تم الإصلاح", "👍 Yes, it is fixed": "👍 نعم، تم الإصلاح", "↩ Not fixed": "↩ لم يتم الإصلاح", "Fixed – check it": "تم الإصلاح – تحقق منه", "In progress": "قيد التنفيذ", "Assigned": "تم التعيين", "🏠 Staff accommodation": "🏠 سكن الموظفين", "🏬 Office": "🏬 المكتب", "📍 Other place": "📍 مكان آخر",
    "Stock": "المخزون", "🔒 Remaining stock by customer and warehouse · PDF / Excel": "🔒 المخزون المتبقي حسب العميل والمستودع · PDF / Excel", "Remaining stock from every Goods IN / OUT note – all customers, one customer or one warehouse. Choose below, then PDF / Excel.": "المخزون المتبقي من كل مذكرات الإدخال والإخراج – كل العملاء أو عميل واحد أو مستودع واحد. اختر بالأسفل ثم PDF / Excel.", "By warehouse": "حسب المستودع", "Items": "الأصناف", "📦 Stock reports": "📦 تقارير المخزون", "📦 Stock on hand": "📦 المخزون الحالي", "📍 Locations": "📍 المواقع",
    "📍 Shelves": "📍 الرفوف", "📍 Put on shelves – scan the shelf": "📍 ضع على الرفوف – امسح الرف", "Scan a shelf, then scan the pallets you put there (or type how many). Repeat for the next shelf.": "امسح الرف، ثم امسح الطبليات التي وضعتها عليه (أو اكتب العدد). كرر للرف التالي.", "✓ All on shelves. To move goods, tap × on the shelf, then put them on the new shelf.": "✓ الكل على الرفوف. لنقل البضاعة اضغط × على الرف ثم ضعها على الرف الجديد.", "📍 Put on shelf": "📍 وضع على الرف", "Scan the pallets put here": "امسح الطبليات الموضوعة هنا", "Save shelf": "حفظ الرف", "📍 Shelf locations": "📍 مواقع الرفوف", "Add ticked goods": "إضافة البضاعة المحددة",
    "🏷️ Print pallet stickers in advance": "🏷️ طباعة ملصقات الطبليات مسبقًا", "🏷️ Pallet stickers in advance": "🏷️ ملصقات طبليات مسبقة", "Print them before the goods come. Stick one on each pallet, then scan it on the Goods IN line.": "اطبعها قبل وصول البضاعة. ألصق واحدًا على كل طبلية ثم امسحه في سطر البضاعة الواردة.", "How many stickers?": "كم ملصق؟", "Make the stickers": "إنشاء الملصقات", "Warehouse and storage type": "المستودع ونوع التخزين", "Printed before": "طُبعت سابقًا", "Print again": "طباعة مرة أخرى",
    "＋ New ID": "＋ رقم جديد", "🏷️ New Pallet IDs": "🏷️ أرقام طبليات جديدة", "Give the numbers": "إعطاء الأرقام", "How many pallets? Each one gets its own number. If the goods already have a Pallet ID sticker, close this and scan it.": "كم طبلية؟ كل واحدة تأخذ رقمها الخاص. إذا كان على البضاعة ملصق رقم طبلية، أغلق هذه النافذة وامسحه.", "After you save the note, tap 🏷️ Pallet labels, print them and stick one on each pallet.": "بعد حفظ السند، اضغط 🏷️ ملصقات الطبليات واطبعها وألصق واحدًا على كل طبلية.",
    "Pallet ID (barcode on the goods)": "رقم الطبلية (الباركود على البضاعة)", "Scan or type": "امسح أو اكتب", "📍 Shelf location – whole shipment": "📍 موقع الرف – للشحنة كاملة", "Each line keeps its own location": "كل سطر يحتفظ بموقعه", "Put the goods on the shelf, then scan the location code. You can also add it later on the note.": "ضع البضاعة على الرف ثم امسح رمز الموقع. يمكنك إضافته لاحقاً من المذكرة.", "📍 Shelf location": "📍 موقع الرف", "Not on a shelf yet": "لم توضع على الرف بعد", "Each line has its own location": "كل سطر له موقعه", "Scan shelf location": "امسح موقع الرف", "Put the goods on the shelf, then scan the location code.": "ضع البضاعة على الرف ثم امسح رمز الموقع.", "Scan the Pallet ID barcode": "امسح باركود رقم الطبلية", "Scan the shelf location code": "امسح رمز موقع الرف",
    "The office follows up": "المكتب يتابع ذلك", "Everyone's Civil ID, passport and other staff documents (only supervisors and above see the numbers and confirm them)": "البطاقة المدنية والجواز ووثائق الموظفين الأخرى للجميع (المشرفون فما فوق فقط يرون الأرقام ويؤكدونها)",
    "days left": "يوم متبقٍ", "day left": "يوم متبقٍ", "days ago": "يوم مضى", "day ago": "يوم مضى", "today": "اليوم",
    "Expiry reminders": "تذكيرات انتهاء الصلاحية", "📧 Email": "📧 البريد الإلكتروني", "✏️ Write": "✏️ كتابة", "📥 Inbox": "📥 الوارد", "● Unread": "● غير مقروء", "⭐ Starred": "⭐ مميز بنجمة", "🚩 Flagged": "🚩 مُعلَّم", "📤 Sent": "📤 تم الإرسال", "Search mail": "ابحث في البريد", "Loading your mail…": "جارٍ تحميل بريدك…", "No emails here": "لا توجد رسائل هنا", "↩ Reply": "↩ رد", "↩↩ All": "↩↩ للكل", "↪ Forward": "↪ إعادة توجيه", "Opening…": "جارٍ الفتح…", "✏️ New email": "✏️ رسالة جديدة", "Cc (optional)": "نسخة (اختياري)", "Subject": "الموضوع", "📎 Attach files": "📎 إرفاق ملفات", "📤 Send": "📤 إرسال", "Sending…": "جارٍ الإرسال…", "Gmail / Google Workspace": "Gmail / Google Workspace", "Sign in with Google": "تسجيل الدخول باستخدام Google", "Sign in with Microsoft": "تسجيل الدخول باستخدام Microsoft", "Other email": "بريد آخر", "📐 Warehouse capacity": "📐 سعة المستودعات", "Warehouse capacity": "سعة المستودعات", "🔒 Only you": "🔒 لك فقط", "All warehouses": "كل المستودعات", "✏️ Total space": "✏️ المساحة الكلية", "+ Add customer start CBM": "+ إضافة CBM البداية للعميل", "Total CBM (storage volume)": "إجمالي CBM (حجم التخزين)", "Total SQM (floor / yard area)": "إجمالي SQM (مساحة الأرضية / الساحة)", "Their total CBM on the start date": "إجمالي CBM لديهم في تاريخ البداية", "Start date": "تاريخ البداية", "SQM they use (optional – Open Yard)": "SQM المستخدمة (اختياري – الساحة المفتوحة)", "Remove start": "إزالة البداية", "↻ Recalculate now": "↻ أعد الحساب الآن", "No customer goods here yet.": "لا توجد بضائع عملاء هنا بعد.", "Only EZ Management can open this page": "فقط EZ Management يمكنه فتح هذه الصفحة", "Please choose the customer": "يرجى اختيار العميل", "Inside the app, with an app password": "داخل التطبيق، بكلمة مرور التطبيق", "How do you want to open your Gmail?": "كيف تريد فتح Gmail؟", "📧 Inside the app (app password)": "📧 داخل التطبيق (كلمة مرور التطبيق)", "Sign in with Google (Google window)": "تسجيل الدخول باستخدام Google (نافذة Google)", "Gmail (app password)": "Gmail (كلمة مرور التطبيق)", "Email provider": "مزود البريد", "Your email address": "عنوان بريدك الإلكتروني", "Password (or app password)": "كلمة المرور (أو كلمة مرور التطبيق)", "Your name on emails you send": "اسمك في الرسائل التي ترسلها", "Mail server settings": "إعدادات خادم البريد", "Checking…": "جارٍ التحقق…", "Moved to the Bin": "نُقلت إلى سلة المحذوفات", "Email is for supervisors, managers and admins": "البريد للمشرفين والمديرين والمسؤولين", "📄 Month summary PDF": "📄 ملخص الشهر PDF", "Share PDF": "مشاركة PDF", "📷 Photos": "📷 الصور", "(optional – meter, receipt, the work)": "(اختياري – العداد، الإيصال، العمل)", "🔧 Service": "🔧 الصيانة", "+ Service done": "+ تمت الصيانة", "🔧 Service done": "🔧 تمت الصيانة", "Next service": "الصيانة القادمة", "Hours left": "الساعات المتبقية", "Overdue": "متأخرة", "Hour meter at the service (h)": "عداد الساعات عند الصيانة (ساعة)", "What was done": "ما الذي تم", "Cost KD (optional)": "التكلفة د.ك (اختياري)", "Service every (running hours)": "الصيانة كل (ساعات تشغيل)", "Oil + filter change": "تغيير الزيت والفلتر", "Full service": "صيانة كاملة", "Repair": "تصليح", "Battery": "بطارية", "Service saved": "تم حفظ الصيانة", "No oil change or full service recorded yet – add the last one": "لم يُسجل تغيير زيت أو صيانة كاملة بعد – أضف الأخيرة", "Only an oil change or a full service starts the 300 hours again.": "تغيير الزيت أو الصيانة الكاملة فقط يبدأ الـ 300 ساعة من جديد.", "Cost KD (optional) – leave empty when it is paid in Maintenance": "التكلفة د.ك (اختياري) – اتركها فارغة إذا دُفعت من قسم الصيانة", "Quotation / bill – photo or PDF (up to 4)": "عرض السعر / الفاتورة – صورة أو PDF (حتى 4)", "Receipt / invoice – photo or PDF (up to 4)": "الإيصال / الفاتورة – صورة أو PDF (حتى 4)", "No service recorded yet – add the last one": "لا توجد صيانة مسجلة – أضف آخر صيانة", "⛽ Litres / hour": "⛽ لتر / ساعة", "⛽ Litres / day": "⛽ لتر / يوم", "💰 KD / hour": "💰 د.ك / ساعة", "💰 KD / day": "💰 د.ك / يوم", "Generator": "المولد", "⚡ Generator diesel": "⚡ ديزل المولد", "Generator diesel": "ديزل المولد", "⛽ Diesel pumped – add": "⛽ تعبئة ديزل – إضافة", "⛽ Diesel pumped": "⛽ تعبئة ديزل", "Pump date": "تاريخ التعبئة", "Hour meter now (running hours on the generator)": "عداد الساعات الآن (ساعات تشغيل المولد)", "Litres pumped": "اللترات المعبأة", "Price per litre (KD)": "سعر اللتر (د.ك)", "Litres / hour": "لتر / ساعة", "Runs / day": "تشغيل / يوم", "KD / hour": "د.ك / ساعة", "Diesel pumps": "تعبئات الديزل", "Change diesel pump": "تعديل التعبئة", "Delete this pump": "حذف هذه التعبئة", "Share summary": "مشاركة الملخص", "Diesel pumps, litres per hour, cost": "تعبئات الديزل، لتر لكل ساعة، التكلفة", "Hours logged": "الساعات المسجلة", "All pumps": "كل التعبئات", "between pumps": "بين التعبئات", "at the pump price": "بسعر التعبئة", "Track diesel pumps": "تتبع تعبئات الديزل", "Service not recorded yet": "لم تُسجل الصيانة بعد", "to record": "للتسجيل", "Is the car new or used?": "هل السيارة جديدة أم مستعملة؟", "Used car": "سيارة مستعملة", "New car": "سيارة جديدة", "First service at (km)": "أول صيانة عند (كم)", "My car service": "صيانة سيارتي", "🚗 My car service": "🚗 صيانة سيارتي", "✅ I did the service": "✅ قمت بالصيانة", "The next reminder counts from this km.": "التذكير القادم يُحسب من هذا العداد.", "Km on the dashboard": "قراءة العداد", "Service saved": "تم حفظ الصيانة", "Reminders stopped": "تم إيقاف التذكيرات", "Stop the reminders": "إيقاف التذكيرات", "Set up": "إعداد", "Plate no. (optional)": "رقم اللوحة (اختياري)", "Make / model (optional)": "الماركة / الموديل (اختياري)", "New car: first service at (km)": "سيارة جديدة: أول صيانة عند (كم)", "Km now": "العداد الآن", "No fuel bill yet": "لا توجد فاتورة وقود بعد", "Services": "الصيانات", "Your own car: service reminders from your fuel bills": "سيارتك الخاصة: تذكيرات الصيانة من فواتير الوقود", "Please type the km on the dashboard.": "يرجى كتابة قراءة العداد.", "Please enter how often the service is (km or months)": "يرجى إدخال مدة الصيانة (كم أو أشهر)", "⏩ Postpone": "⏩ تأجيل", "⏩ Postpone to another day": "⏩ تأجيل إلى يوم آخر", "Postpone": "تأجيل", "New date": "التاريخ الجديد", "Tomorrow": "غداً", "In 2 days": "بعد يومين", "Next week": "الأسبوع القادم", "Why": "السبب", "Customer asked to postpone": "طلب العميل التأجيل", "Truck / container not ready": "الشاحنة / الحاوية غير جاهزة", "Customs clearance not done": "التخليص الجمركي لم ينته", "Documents not ready": "المستندات غير جاهزة", "No space / team busy": "لا توجد مساحة / الفريق مشغول", "Weather": "الطقس", "Please choose the new date (today or later).": "يرجى اختيار التاريخ الجديد (اليوم أو بعده).", "That is the same date and time.": "هذا نفس التاريخ والوقت.", "fuel bill": "فاتورة الوقود", "First service": "الصيانة الأولى", "Service due": "موعد الصيانة", "km left": "كم متبقية", "km over": "كم متجاوزة", "days over": "أيام متأخرة", "🔧 Record service": "🔧 تسجيل الصيانة", "🔧 Record the service": "🔧 تسجيل الصيانة", "🔧 Vehicle service": "🔧 صيانة المركبات", "Vehicle service": "صيانة المركبات", "due / overdue": "مستحقة / متأخرة", "Overdue": "متأخرة", "See all →": "عرض الكل ←", "✅ Renewed": "✅ تم التجديد", "✓ Done": "✓ تم", "Show again": "إظهار مرة أخرى", "Show the reminder again": "إظهار التذكير مرة أخرى", "✅ Renewed – new date": "✅ تم التجديد – تاريخ جديد", "✓ Mark done": "✓ تحديد كمنجز", "✓ Mark as done?": "✓ تحديد كمنجز؟", "New expiry date": "تاريخ الانتهاء الجديد", "Number (change it if the new one is different)": "الرقم (غيّره إذا كان الجديد مختلفاً)", "Save new date": "حفظ التاريخ الجديد", "What was done? (optional)": "ماذا تم؟ (اختياري)", "Please enter the new expiry date.": "يرجى إدخال تاريخ الانتهاء الجديد.", "Marked done": "تم التحديد كمنجز", "The reminder shows again": "سيظهر التذكير مرة أخرى", "Within 7 days": "خلال 7 أيام", "Within 60 days": "خلال 60 يوماً", "Marked done (date not changed yet)": "محددة كمنجزة (لم يتغير التاريخ بعد)", "✅ Nothing waiting": "✅ لا شيء بانتظارك", "No document expires in the next 60 days.": "لا توجد وثيقة تنتهي خلال الـ 60 يوماً القادمة.", "🪪 Staff documents": "🪪 وثائق الموظفين", "🚗 Vehicles": "🚗 المركبات", "Civil ID, passport, vehicle papers": "البطاقة المدنية، الجواز، أوراق المركبات", "📄 Documents": "📄 الوثائق", "Documents and expiry dates": "الوثائق وتواريخ الانتهاء", "Registration (istimara)": "دفتر المركبة (الاستمارة)", "Registration (istimara) no. (optional)": "رقم الاستمارة (اختياري)", "Insurance company / policy no. (optional)": "شركة التأمين / رقم الوثيقة (اختياري)", "Other documents": "وثائق أخرى", "+ Add another document (permit, pass, extinguisher…)": "+ إضافة وثيقة أخرى (تصريح، بطاقة دخول، طفاية…)", "Municipality / food transport permit": "تصريح البلدية / نقل الأغذية", "MOI / traffic permit": "تصريح الداخلية / المرور", "Port pass (KPA)": "تصريح الميناء", "Fire extinguisher": "طفاية الحريق", "Tracking device (GPS)": "جهاز التتبع (GPS)", "Vehicle / gate pass": "تصريح المركبة / البوابة", "No date": "بدون تاريخ", "Valid": "ساري", "Insurance": "التأمين",
    // ---- navigation and common ----
    "EZ Staff": "EZ Staff", "Home": "الرئيسية", "My time": "وقتي", "Profile": "الملف الشخصي", "Dashboard": "لوحة التحكم",
    "Time": "الوقت", "Fuel": "الوقود", "Payroll": "الرواتب", "Me": "أنا", "People": "الموظفون", "Add bill": "إضافة فاتورة",
    "Bills": "الفواتير", "Claims": "المطالبات", "Monthly": "شهري", "Back": "رجوع", "Cancel": "إلغاء", "Save": "حفظ",
    "Close": "إغلاق", "Delete": "حذف", "Edit": "تعديل", "Change": "تغيير", "Remove": "إزالة", "Yes": "نعم", "No": "لا",
    "Search": "بحث", "Details": "التفاصيل", "See all": "عرض الكل", "All": "الكل", "Clear": "مسح", "Start": "ابدأ",
    "Status": "الحالة", "Date": "التاريخ", "Note": "ملاحظة", "Note (optional)": "ملاحظة (اختياري)", "Total": "المجموع",
    "Today": "اليوم", "This month": "هذا الشهر", "This year": "هذه السنة", "Month": "الشهر", "Day": "اليوم", "Days": "الأيام",
    "Hours": "الساعات", "Minutes": "الدقائق", "Saved": "تم الحفظ", "Saving…": "جارٍ الحفظ…", "Choose": "اختر", "Choose…": "اختر…",
    "Nothing here": "لا يوجد شيء هنا", "None yet": "لا يوجد بعد", "No data yet": "لا توجد بيانات بعد", "(optional)": "(اختياري)",
    "(you)": "(أنت)", "Office": "المكتب", "Staff": "الموظفون", "Everyone": "الجميع", "Schedule orders": "جدولة الطلبات", "+ Schedule order": "+ جدولة طلب", "Schedule order": "جدولة طلب", "Receiving (IN) and dispatch (OUT) booked ahead: containers, trucks, goods and the team.": "الاستلام (دخول) والتسليم (خروج) محجوزة مسبقاً: الحاويات والشاحنات والبضائع والفريق.",
    "▼ Receiving (IN)": "▼ استلام (دخول)", "▲ Dispatch (OUT)": "▲ تسليم (خروج)", "Time slot (expected arrival)": "موعد الوصول المتوقع", "How long it takes (time reserved)": "المدة المتوقعة (الوقت المحجوز)", "Dock / bay (optional)": "الرصيف / البوابة (اختياري)",
    "Containers / trucks": "الحاويات / الشاحنات", "+ Add container / truck": "+ إضافة حاوية / شاحنة", "Expected goods": "البضائع المتوقعة", "Team and equipment": "الفريق والمعدات", "Customer documents": "مستندات العميل",
    "Upload Excel / CSV": "رفع ملف إكسل / CSV", "Book order": "حجز الطلب", "🚚 Truck arrived": "🚚 وصلت الشاحنة", "▶ Start working": "▶ بدء العمل", "Truck arrived": "وصلت الشاحنة", "Working": "قيد العمل", "Scheduled": "مجدول",
    "Read the packing list": "قراءة قائمة التعبئة", "Also keep this file with the order": "احتفظ بالملف مع الطلب أيضاً", "Turnaround": "مدة المعالجة", "Avg turnaround": "متوسط مدة المعالجة", "On time (week)": "في الموعد (الأسبوع)",
    "Handling": "المناولة", "Temperature": "درجة الحرارة", "☢ Dangerous goods (DG)": "☢ بضائع خطرة", "Special items (fragile, heavy, dangerous goods – paint, chemicals, gas, batteries)": "مواد خاصة (قابلة للكسر، ثقيلة، بضائع خطرة – دهانات، كيماويات، غاز، بطاريات)", "Dangerous goods class / UN number (from the diamond label)": "فئة البضائع الخطرة / رقم الأمم المتحدة (من الملصق)", "🍷 Fragile": "🍷 قابل للكسر", "Week PDF": "PDF الأسبوع", "Open schedule →": "فتح الجدول ←", "Cancel order": "إلغاء الطلب", "📍 Site visit": "📍 زيارة موقع", "📍 Visits": "📍 الزيارات", "Purpose of the visit": "الغرض من الزيارة", "Site address": "عنوان الموقع", "Contact person": "الشخص المسؤول للتواصل", "Contact phone": "هاتف التواصل",
    "📍 Arrived at site": "📍 وصلت إلى الموقع", "✅ Finish visit: fill the report": "✅ إنهاء الزيارة: تعبئة التقرير", "🧭 Navigate": "🧭 الاتجاهات", "Visit report": "تقرير الزيارة", "Time on site": "المدة في الموقع",
    "Customer confirms": "تأكيد العميل", "Customer name": "اسم العميل", "✅ Save and finish visit": "✅ حفظ وإنهاء الزيارة", "📝 Make a proposal": "📝 إعداد عرض سعر", "🗓️ Book the receiving (IN)": "🗓️ حجز الاستلام (دخول)",
    "Where (warehouse / place) – tap one or more": "أين (المستودع / المكان) – اختر واحداً أو أكثر", "How much of the total is for each warehouse? (KD)": "كم من الإجمالي لكل مستودع؟ (د.ك)", "Share equally": "تقسيم بالتساوي", "How do you want to give the amount?": "كيف تريد إدخال المبلغ؟", "📅 Record day by day (optional)": "📅 تسجيل يوم بيوم (اختياري)", "＋ Add another day": "＋ إضافة يوم آخر", "Remove this day": "إزالة هذا اليوم", "From (optional)": "من (اختياري)", "Rate (optional)": "السعر (اختياري)", "💰 One total amount": "💰 مبلغ إجمالي واحد", "🏢 Each warehouse": "🏢 لكل مستودع", "Total amount for all these places (KD)": "المبلغ الإجمالي لكل هذه المواقع (د.ك)", "Type the total here, or fill the work below – it is the same amount.": "اكتب الإجمالي هنا أو املأ العمل بالأسفل – نفس المبلغ.", "Worked out from the work lines below.": "محسوب من بنود العمل بالأسفل.", "Several warehouses (one total)": "عدة مستودعات (إجمالي واحد)", "Shared equally – type an amount to change it.": "مقسّم بالتساوي – اكتب مبلغاً لتغييره.", "For which customer? (optional)": "لأي عميل؟ (اختياري)", "No customer – our own work": "بدون عميل – عملنا الخاص", "📦 Same CBM as received (with the shared total)": "📦 نفس الحجم المستلم (مع الإجمالي الموزّع)", "Site survey – check the goods before we quote / collect": "معاينة الموقع – فحص البضائع قبل التسعير / الاستلام", "Pickup / collection": "استلام من الموقع", "Inspection / stock count": "تفتيش / جرد", "Meeting": "اجتماع", "Delivery at site": "تسليم في الموقع", "Next step": "الخطوة التالية", "Cancel visit": "إلغاء الزيارة", "Customer report": "تقرير العميل", "📤 Scan → Goods OUT": "📤 امسح ← إخراج بضاعة", "Scan → Goods OUT": "امسح ← إخراج بضاعة", "Warehouse map": "خريطة المستودع", "CBM": "CBM", "CBM calculator": "حاسبة CBM", "✨ Read a packing list": "✨ قراءة قائمة التعبئة", "Photo or PDF – the goods lines fill by themselves, you check them.": "صورة أو PDF – تُملأ أسطر البضاعة تلقائياً وأنت تراجعها.", "Choose photo / PDF": "اختر صورة / PDF", "✨ Looking at the photo…": "✨ جارٍ فحص الصورة…", "✨ Describe from the photo": "✨ وصف من الصورة", "✨ Written automatically – check it.": "✨ كُتب تلقائياً – راجعه.", "ON – tap + Add item and take the photo, it fills by itself": "مفعّل – اضغط + إضافة صنف والتقط الصورة وتُملأ البيانات تلقائياً", "✨ Read an item list": "✨ قراءة قائمة أصناف", "Photo or PDF of the customer’s list – the items are made for you, you check and save.": "صورة أو PDF لقائمة العميل – تُجهّز الأصناف تلقائياً وأنت تراجع وتحفظ.", "Photo of the item": "صورة الصنف", "✨ Take the photo with the label in view – the boxes fill by themselves, you check and save.": "✨ التقط الصورة مع ظهور الملصق – تُملأ الخانات تلقائياً وأنت تراجع وتحفظ.", "Save the ticked items": "حفظ الأصناف المحددة", "✨ Auto": "✨ تلقائي", "ON – take the photo of the registration card, the boxes fill by themselves": "مفعّل – التقط صورة دفتر المركبة وتُملأ الخانات تلقائياً", "✨ Take a clear, straight photo of the whole card – the boxes fill by themselves, you check and save.": "✨ التقط صورة واضحة ومستقيمة للدفتر كاملاً – تُملأ الخانات تلقائياً وأنت تراجع وتحفظ.", "✨ Reading the card…": "✨ جارٍ قراءة الدفتر…", "✨ Fill the boxes from the card photo": "✨ املأ الخانات من صورة الدفتر", "🔍 Open the card": "🔍 افتح الدفتر", "Reset": "إعادة", "Crop the photo": "قص الصورة", "Drag the corners to crop, or keep the original": "اسحب الزوايا للقص، أو احتفظ بالأصل", "Keep original": "احتفظ بالأصل", "✂ Use cropped": "✂ استخدم المقصوصة", "The page changed – please take the photo again": "تغيّرت الصفحة – يرجى التقاط الصورة مرة أخرى", "↻ Read again": "↻ اقرأ مرة أخرى", "ON – take the photo, the name and quantity fill by themselves": "مفعّل – التقط الصورة ويُكتب الاسم والكمية تلقائياً", "OFF – manual, you type everything": "متوقف – يدوي، تكتب كل شيء بنفسك", "Tap what is right:": "اضغط على الصحيح:", "✨ Written automatically – check it. Tap what is right:": "✨ كُتب تلقائياً – راجعه. اضغط على الصحيح:", "Not sure what this is – please type it.": "غير واضح ما هذا – يرجى الكتابة.", "↻ Try again": "↻ حاول مرة أخرى", "✨ Packing list": "✨ قائمة التعبئة", "Reading the list… this can take up to a minute.": "جارٍ قراءة القائمة… قد يستغرق ذلك دقيقة.", "Add to the form": "إضافة إلى النموذج", "Cargo Calculator": "حاسبة الشحن", "Load CBM": "CBM التحميل", "Load CBM = what really goes in (about 85% of the container). Depends on the goods and packing.": "CBM التحميل = ما يدخل فعلاً (حوالي 85% من الحاوية). يعتمد على البضاعة والتغليف.", "Quick CBM and container sizes": "حساب CBM ومقاسات الحاويات بسرعة", "📦 CBM": "📦 CBM", "🚢 Containers": "🚢 الحاويات", "Size in": "المقاس بـ", "Quantity": "الكمية", "Type length, width and height": "اكتب الطول والعرض والارتفاع", "Fits in": "يتسع في", "↺ Clear all": "↺ مسح الكل", "⚡ Generator": "⚡ المولّد", "Generator": "المولّد", "Generator hours": "ساعات المولّد", "Generator running hours": "ساعات تشغيل المولّد", "⚡ Generator log": "⚡ سجل المولّد", "Running hours and diesel per day / week / month": "ساعات التشغيل والديزل يومياً / أسبوعياً / شهرياً", "+ Log hours": "+ تسجيل الساعات", "⚙ Generators": "⚙ المولّدات", "Running hours each day (out of 24) and diesel pumped. Log every day; on pump days also type the litres.": "ساعات التشغيل كل يوم (من 24) والديزل المعبأ. سجّل كل يوم، وفي أيام التعبئة اكتب اللترات أيضاً.", "No generator added yet": "لم تتم إضافة مولّد بعد", "+ Add generator": "+ إضافة مولّد", "Ask the office to add the generator.": "اطلب من المكتب إضافة المولّد.", "Not logged yet": "لم يُسجَّل بعد", "Logged": "مسجّل", "Log now": "سجّل الآن", "Report": "التقرير", "Day": "يوم", "Week": "أسبوع", "Month": "شهر", "All generators": "كل المولّدات", "Running hours": "ساعات التشغيل", "Average per day": "المعدل اليومي", "Diesel pumped": "الديزل المعبأ", "Litres per hour": "لتر لكل ساعة", "fill to fill": "من تعبئة إلى تعبئة", "Day by day": "يوم بيوم", "Running hours (of 24)": "ساعات التشغيل (من 24)", "Meter": "العدّاد", "By": "بواسطة", "Not logged": "غير مسجّل", "Nothing in this period": "لا شيء في هذه الفترة", "Between diesel pumps": "بين تعبئات الديزل", "Pumped on": "تاريخ التعبئة", "Since the pump on": "منذ التعبئة في", "Days": "الأيام", "Hours ran": "ساعات التشغيل", "Diesel": "الديزل", "L / hour": "لتر / ساعة", "No two diesel pumps yet in this period": "لا توجد تعبئتان للديزل في هذه الفترة بعد", "Log generator hours": "تسجيل ساعات المولّد", "Change the log": "تعديل السجل", "Date": "التاريخ", "Running hours this day (out of 24)": "ساعات التشغيل في هذا اليوم (من 24)", "Ran all day (24 h)": "عمل طوال اليوم (24 س)", "Off all day (0)": "متوقف طوال اليوم (0)", "Diesel pumped this day (litres) – 0 if none": "الديزل المعبأ في هذا اليوم (لتر) – 0 إن لم يُعبأ", "Hour meter reading (optional)": "قراءة عدّاد الساعات (اختياري)", "Note (optional)": "ملاحظة (اختياري)", "Save": "حفظ", "Save changes": "حفظ التعديلات", "Cancel": "إلغاء", "Delete this log": "حذف هذا السجل", "Use as today's hours": "استخدمها كساعات اليوم", "Change generator": "تعديل المولّد", "Add generator": "إضافة مولّد", "Name (e.g. Generator 1 – Ardiya)": "الاسم (مثال: مولّد 1 – العارضية)", "Warehouse / site": "المستودع / الموقع", "Diesel tank size (litres, optional)": "سعة خزان الديزل (لتر، اختياري)", "Not in use any more (hide it)": "لم يعد مستخدماً (إخفاء)", "Not in use": "غير مستخدم", "✓ Today logged": "✓ تم تسجيل اليوم", "Track generator hours and diesel": "تتبّع ساعات المولّد والديزل", "Add your generator to start": "أضف المولّد للبدء", "Generator log on": "سجل المولّد مفعّل", "Generator log off": "سجل المولّد متوقف", "Delete this log?": "حذف هذا السجل؟", "Excel": "Excel", "⬇ PDF": "⬇ PDF", "Share": "مشاركة", "🗑 Delete": "🗑 حذف", "Account": "الحساب", "⏸ Turn off (deactivate)": "⏸ إيقاف (تعطيل)", "▶ Turn on (activate)": "▶ تشغيل (تفعيل)", "🗑 Delete account + email": "🗑 حذف الحساب + البريد", "Delete for good": "حذف نهائي", "Type DELETE to confirm": "اكتب DELETE للتأكيد", "Remove from the app only": "إزالة من التطبيق فقط", "Deleting…": "جارٍ الحذف…", "CBM · 20ft / 40ft containers": "CBM · حاويات 20 / 40 قدم", "CBM and 20ft / 40ft containers": "CBM وحاويات 20 / 40 قدم", "Standard container inside sizes. Real loading depends on the goods and packing.": "مقاسات الحاويات الداخلية القياسية. التحميل الفعلي يعتمد على البضاعة والتغليف.", "tons max": "طن كحد أقصى",  "CBM · SQM · pallets · 20ft / 40ft containers": "CBM · م² · طبليات · حاويات 20 / 40 قدم", "🦓 Zebra label printer (ZPL)": "🦓 طابعة ملصقات Zebra (ZPL)", "Label size": "مقاس الملصق", "Printer dpi": "دقة الطابعة", "Code on the label": "الرمز على الملصق", "QR + barcode": "QR + باركود", "QR only": "QR فقط", "Barcode only (Code 128)": "باركود فقط (Code 128)", "⬇ ZPL file": "⬇ ملف ZPL", "Share ZPL": "مشاركة ZPL", "⬇ CSV for ZebraDesigner": "⬇ CSV لبرنامج ZebraDesigner", "⬇ PDF (A4)": "⬇ PDF (A4)", "Operations schedule": "جدول العمليات", "Team Leader": "قائد الفريق", "Only the responsible person or the person who booked this visit fills the report.": "فقط الشخص المسؤول أو من حجز هذه الزيارة يملأ التقرير.", "🗓️ Updates the schedule": "🗓️ يحدّث جدول العمليات", "May update the schedule": "يمكنه تحديث الجدول", "Schedule: view only": "الجدول: للعرض فقط", "👁 View only – supervisors and above, or staff allowed by EZ Management, update and finish operations.": "👁 للعرض فقط – المشرفون ومن فوقهم، أو الموظفون المسموح لهم من EZ Management، يحدّثون العمليات وينهونها.", "Only supervisors and above, or staff allowed by EZ Management, fill the report.": "فقط المشرفون ومن فوقهم، أو الموظفون المسموح لهم من EZ Management، يملؤون التقرير.", "📊 Changes the schedule sheet link": "📊 يغيّر رابط جدول العمليات", "May change the schedule sheet link": "يمكنه تغيير رابط جدول العمليات", "Schedule sheet link: EZ Management only": "رابط جدول العمليات: EZ Management فقط", "Only EZ Management and sheet editors (check it first)": "EZ Management ومن يعدّل الرابط فقط (للتجربة أولاً)", "Others": "أخرى", "✏️ Change sheet link": "✏️ تغيير رابط الجدول", "🔗 Add Google Sheet link": "🔗 إضافة رابط Google Sheet", "Schedule sheet": "جدول العمليات (Sheet)", "Open in Google Sheets · full schedule details": "افتح في Google Sheets · تفاصيل الجدول كاملة", "Save link": "حفظ الرابط", "Who sees the button": "من يرى الزر", "✅ Noticed – I confirm": "✅ اطلعت – أؤكد", "✅ Tap to confirm →": "✅ اضغط للتأكيد ←", "✅ Tap to confirm": "✅ اضغط للتأكيد", "Who confirmed they noticed it": "من أكّد أنه اطلع عليه", "Open announcements": "فتح الإعلانات", "Could not confirm: the new Firebase rules are not published yet – tell EZ Management.": "تعذّر التأكيد: قواعد Firebase الجديدة لم تُنشر بعد – أبلغ EZ Management.", "Confirmed": "تم التأكيد", "Not yet": "لم يؤكد بعد", "Everyone ✓": "الجميع ✓", "✅ Ask them to confirm: each person taps “Noticed – I confirm” and you see who did": "✅ اطلب التأكيد: كل شخص يضغط “اطلعت – أؤكد” وترى من أكد", "Everyone – supervisors, managers and admins work on it, other staff only view it": "الجميع – المشرفون والمدراء والمسؤولون يعملون عليه، وباقي الموظفين للعرض فقط", "View the full schedule (read only)": "عرض الجدول كاملاً (للقراءة فقط)", "Only me (check it first)": "أنا فقط (للتجربة أولاً)", "Supervisors, managers and admins": "المشرفون والمدراء والمسؤولون", "Remove link": "حذف الرابط", "Google Sheet link": "رابط Google Sheet", "Name on the button": "الاسم على الزر", "No operations booked in the app.": "لا توجد عمليات محجوزة في التطبيق.", "No operations booked in the app – open the schedule sheet below.": "لا توجد عمليات في التطبيق – افتح جدول العمليات بالأسفل.", "All": "الكل", " full + last one ": " ممتلئة + الأخيرة ", "CBM space left": "CBM مساحة متبقية", "Load CBM each": "CBM تحميل لكل حاوية", "needed": "مطلوبة", "Palletised": "على طبليات", "Floor loaded (loose)": "تحميل أرضي (سائب)", "Mixed": "مختلط", "Cross-dock": "مناولة مباشرة (Cross-dock)", "Full schedule →": "الجدول الكامل ←", "+ Add operation": "+ إضافة عملية", "No operations booked.": "لا توجد عمليات محجوزة.", "No operations booked – tap + Add operation.": "لا توجد عمليات محجوزة – اضغط + إضافة عملية.", "Not finished": "لم تنتهِ", "▼ RECEIVING IN": "▼ استلام (دخول)", "▲ DELIVERY OUT": "▲ تسليم (خروج)", "📋 SURVEY": "📋 معاينة", "Only supervisors, managers and admins add operations.": "فقط المشرفون والمدراء والمسؤولون يضيفون العمليات.", "Sign in to see the operations schedule.": "سجّل الدخول لرؤية جدول العمليات.", 
  "Calculator": "الحاسبة", "CBM, SQM, pallets and containers in seconds.": "CBM والمتر المربع والطبليات والحاويات في ثوانٍ.", "CBM & container calculator": "حاسبة CBM والحاويات", "Containers, pallets, CBM and SQM in seconds.": "الحاويات والطبليات وCBM والمتر المربع في ثوانٍ.", "1 · Containers": "1 · الحاويات", "2 · Your goods (cartons / boxes)": "2 · بضائعك (كراتين / صناديق)", "3 · How many containers do these goods need?": "3 · كم حاوية تحتاج هذه البضائع؟", "4 · Space in our warehouse": "4 · المساحة في مستودعنا", "Pallet": "الطبلية", "Stack pallets 2 high?": "رصّ الطبليات طابقين؟", "No": "لا", "Yes": "نعم", "Containers": "الحاويات", "Total CBM": "إجمالي CBM", "Pallets": "الطبليات", "Floor SQM": "مساحة الأرضية م²", "Type": "النوع", "Max kg": "أقصى وزن كغ", "How many": "العدد", "Total": "الإجمالي", "Length": "الطول", "Width": "العرض", "Height": "الارتفاع", "Qty": "الكمية", "kg each": "كغ للواحدة", "+ Add another size": "+ إضافة مقاس آخر", "Clear": "مسح", "Share the result": "مشاركة النتيجة", "Type L × W × H to see the CBM.": "اكتب الطول × العرض × الارتفاع لعرض CBM.", "Cartons": "الكراتين", "Pallet positions": "مواقع الطبليات", "Floor for the pallets": "أرضية الطبليات", "With aisles (rough)": "مع الممرات (تقريباً)", "Stored CBM": "CBM المخزّن", "Hours & OT report": "تقرير الساعات والعمل الإضافي", "📊 Hours & OT report (for HR)": "📊 تقرير الساعات والعمل الإضافي (للموارد البشرية)", "Hours worked": "ساعات العمل", "Overtime approved": "العمل الإضافي المعتمد", "OT waiting": "إضافي بالانتظار", "Every day": "كل يوم", "Days worked": "أيام العمل", "✔ Final approve": "✔ اعتماد نهائي", "Final approval": "الاعتماد النهائي", "Give final approval to all?": "اعتماد نهائي للجميع؟", "Excel": "Excel", "Share PDF": "مشاركة PDF", "🗺️ Warehouse map": "🗺️ خريطة المستودع", "LIVE · from the IN / OUT notes": "مباشر · من سندات الدخول / الخروج", "📺 Big screen": "📺 شاشة كبيرة", "✕ Exit big screen": "✕ خروج من الشاشة الكبيرة", "Find a customer, item or location…": "ابحث عن عميل أو صنف أو موقع…", "🎨 Customers": "🎨 العملاء", "⏳ Age": "⏳ العمر", "📦 CBM": "📦 CBM", "Locations used": "المواقع المستخدمة", "Empty now": "فارغ الآن", "CBM stored": "CBM المخزّن", "Sitting 90+ days": "مخزّن 90+ يوماً", "Moved today": "تحرّك اليوم", "racks": "رفوف", "Empty": "فارغ", "Under 30 days": "أقل من 30 يوماً", "30–90 days": "30–90 يوماً", "90–180 days": "90–180 يوماً", "180+ days · slow": "180+ يوماً · بطيء", "Little CBM → a lot": "CBM قليل ← كثير", "Refresh": "تحديث", "🗺️ See on the map": "🗺️ اعرض على الخريطة", "📤 Goods OUT / details": "📤 إخراج بضاعة / التفاصيل", "Open location": "افتح الموقع", "Close": "إغلاق", "Live: who is stored where · find any customer's goods": "مباشر: من مخزّن وأين · ابحث عن بضائع أي عميل", "Scan pallet / location": "امسح الطبلية / الموقع", "Location codes": "رموز المواقع", "📍 Print location codes (QR)": "📍 طباعة رموز المواقع (QR)", "Nothing stored here now": "لا يوجد شيء مخزّن هنا الآن", "Items here": "الأصناف هنا", "Scan another": "امسح آخر", "🏷️ Print this location code": "🏷️ طباعة رمز هذا الموقع", "Add & scan next": "أضف وامسح التالي", "📤 Goods OUT": "📤 إخراج بضاعة", "Which goods are going out?": "ما البضاعة الخارجة؟", "EZ Scan": "EZ Scan", "Start scanning": "ابدأ المسح", "One scanner for everything with a QR code.": "ماسح واحد لكل ما يحمل رمز QR.", "What you can scan": "ما يمكنك مسحه", "The QR poster at the warehouse": "ملصق QR في المستودع", "Clock in with one scan. Scan again to switch warehouse or clock out. Your GPS is saved too.": "سجّل حضورك بمسحة واحدة. امسح مرة أخرى لتغيير المستودع أو لتسجيل الانصراف. يُحفظ موقعك أيضاً.", "Pallet labels": "ملصقات الطبليات", "Goods IN / OUT note PDFs": "ملفات PDF لسندات الدخول / الخروج", "For the office": "للمكتب", "🖨️ Clock-in QR posters (PDF)": "🖨️ ملصقات QR للحضور (PDF)", "Scan the warehouse QR to clock in": "امسح رمز QR للمستودع لتسجيل الحضور", "Scan QR · clock out or switch": "امسح QR · انصراف أو تغيير المستودع", "Scan a QR code": "امسح رمز QR", "Point the camera at the QR code": "وجّه الكاميرا نحو رمز QR", "🔦 Light": "🔦 الإضاءة", "🖼️ Photo of a QR": "🖼️ صورة رمز QR", "⌨️ Type the code": "⌨️ اكتب الرمز", "Scan the pallet labels": "امسح ملصقات الطبليات", "📷 Scan labels": "📷 امسح الملصقات", "🏷️ Pallet labels (QR)": "🏷️ ملصقات الطبليات (QR)", "🏷️ Pallet labels": "🏷️ ملصقات الطبليات", "In stock now": "المتوفر الآن", "Received": "المستلم", "Taken out": "المُخرج", "Movements": "الحركات", "📤 Goods OUT from this pallet": "📤 إخراج بضاعة من هذه الطبلية", "🏷️ Print label again": "🏷️ طباعة الملصق مرة أخرى", "⬇ Labels PDF": "⬇ ملصقات PDF", "One per line": "ملصق لكل سطر", "One per pallet": "ملصق لكل طبلية", "One per package": "ملصق لكل طرد", "QR scan saved with your clock in.": "تم حفظ مسح QR مع تسجيل حضورك.", "Clock-in point": "نقطة تسجيل الحضور", "Clock in / out here": "سجّل الحضور / الانصراف هنا", "Storage charges": "رسوم التخزين", "💰 Storage charges": "💰 رسوم التخزين", "Weekly": "أسبوعي", "Monthly": "شهري", "Charge on": "الاحتساب على", "Total storage charges": "إجمالي رسوم التخزين", "💾 Save rate for this customer": "💾 حفظ السعر لهذا العميل", "This month": "هذا الشهر", "Last month": "الشهر الماضي", "Last 3 months": "آخر 3 أشهر", "This year": "هذه السنة", "All time": "كل الفترات", "Choose dates": "اختر التواريخ", "Share report": "مشاركة التقرير", "⬇ Download PDF": "⬇ تحميل PDF", "Customer movement ledger": "سجل حركة بضائع العملاء", "+ Add movements": "+ إضافة حركات", "Add movements": "إضافة حركات", "Job order number (QuickMove)": "رقم أمر العمل (QuickMove)",
    "Customer name (if not in the list)": "اسم العميل (إن لم يكن في القائمة)", "Opening": "الرصيد الافتتاحي", "Closing": "الرصيد الختامي", "Closing balance": "الرصيد الختامي", "+ Add line": "+ إضافة سطر",
    "Save all lines": "حفظ كل الأسطر", "Share statement": "مشاركة الكشف", "Share month summary": "مشاركة ملخص الشهر", "⬇ Month summary PDF": "⬇ ملخص الشهر PDF", "Excel (all entries)": "إكسل (كل القيود)", "Delete this entry": "حذف هذا القيد", "Change entry": "تعديل القيد", "All tasks →": "كل المهام ←", "For": "إلى", "Settings saved": "تم حفظ الإعدادات",
    "Go home": "الرئيسية", "Open dashboard": "فتح لوحة التحكم", "Reports": "التقارير", "History": "السجل", "Form": "النموذج",
    "Appearance": "المظهر", "Light": "فاتح", "Dark": "داكن", "Auto": "تلقائي", "Language": "اللغة", "Sign out": "تسجيل الخروج",
    "Upload now": "رفع الآن", "Uploaded": "تم الرفع", "Uploading": "جارٍ الرفع", "Version": "الإصدار", "Trend": "الاتجاه",
    "Average": "المتوسط", "Rate": "المعدل", "Source": "المصدر", "Server": "الخادم", "Check": "تحقق", "Add": "إضافة",

    // ---- sign in / account ----
    "Sign in": "تسجيل الدخول", "Create account": "إنشاء حساب", "Full name": "الاسم الكامل", "Employee ID": "الرقم الوظيفي",
    "Department": "القسم", "Vehicle number": "رقم المركبة", "Vehicle number (optional)": "رقم المركبة (اختياري)",
    "Work email": "البريد الإلكتروني للعمل", "Password": "كلمة المرور", "Forgot password?": "نسيت كلمة المرور؟",
    "New accounts start as Driver. An administrator can give office roles.": "الحسابات الجديدة تبدأ كسائق/موظف. يمكن للمسؤول منح صلاحيات المكتب.",
    "Please enter your full name and employee ID.": "يرجى إدخال الاسم الكامل والرقم الوظيفي.",
    "Type your email first, then tap Forgot password.": "اكتب بريدك الإلكتروني أولاً، ثم اضغط نسيت كلمة المرور.",
    "Password reset email sent to": "تم إرسال رسالة إعادة تعيين كلمة المرور إلى",
    "Waiting for approval": "بانتظار الموافقة", "Waiting to be allowed": "بانتظار السماح", "waiting to be allowed": "بانتظار السماح",
    "Your account (": "حسابك (", "Your account is turned off": "حسابك موقوف", "Ask the admin to turn it back on.": "اطلب من المسؤول إعادة تشغيله.",
    ") was created. The admin needs to allow it before you can add fuel bills. This page opens by itself once you are allowed.":
      ") تم إنشاؤه. يجب أن يسمح به المسؤول قبل أن تتمكن من استخدام التطبيق. ستفتح هذه الصفحة تلقائياً عند السماح.",
    "Profile saved": "تم حفظ الملف الشخصي", "Save profile": "حفظ الملف الشخصي", "Save changes": "حفظ التغييرات",
    "These details go on every claim form.": "هذه البيانات تظهر في كل نموذج مطالبة.", "Your signature": "توقيعك",
    "Driver": "سائق", "Driver / Staff": "سائق / موظف", "Supervisor": "مشرف", "Manager": "مدير", "Admin": "مسؤول",
    "Driver / Staff:": "سائق / موظف:", "Supervisor:": "مشرف:", "Manager:": "مدير:", "Admin:": "مسؤول:", "Roles": "الأدوار",
    "Operations": "العمليات", "Logistics": "اللوجستيات", "Warehouse": "المستودع", "Delivery": "التوصيل", "Sales": "المبيعات",
    "Administration": "الإدارة", "No employee ID": "بدون رقم وظيفي", "no ID": "بدون رقم", "No vehicle": "بدون مركبة", "no vehicle": "بدون مركبة",
    "Hello,": "مرحباً،", "Install on your phone": "التثبيت على هاتفك", "Add to Home Screen": "إضافة إلى الشاشة الرئيسية",
    "Add to Home screen": "إضافة إلى الشاشة الرئيسية",

    // ---- warehouses ----
    "Ardiya": "العارضية", "Shuaiba": "الشعيبة", "Mina Abdulla": "ميناء عبدالله", "Open Yard": "الساحة المفتوحة",
    "Warehouses": "المستودعات", "Warehouse (in)": "المستودع (دخول)", "Warehouse (out)": "المستودع (خروج)",

    // ---- attendance ----
    "Attendance": "الحضور", "Attendance ·": "الحضور ·", "Clock in": "تسجيل الحضور", "Clock out": "تسجيل الانصراف",
    "Clocked in": "حاضر", "Clocked out": "تم الانصراف", "Clocked in at": "تم تسجيل الحضور في", "Clocked out · worked": "تم الانصراف · عملت",
    "Not clocked in": "لم يتم تسجيل الحضور", "Not clocked in today": "لم يسجل الحضور اليوم", "Off": "خارج الدوام",
    "Tap where you are working to clock in:": "اضغط على مكان عملك لتسجيل الحضور:", "Switch warehouse": "تغيير المستودع", "Vehicle": "المركبة", "🚗 My own vehicle (regular bill)": "🚗 سيارتي الخاصة (فاتورة عادية)", "Petrol": "بنزين", "Super petrol": "بنزين سوبر",
    "Diesel": "ديزل", "Super diesel": "ديزل سوبر", "⛽ Fuel prices": "⛽ أسعار الوقود", "Save prices": "حفظ الأسعار", "Fuel prices saved": "تم حفظ أسعار الوقود",
    "Company vehicle? Choose it here. Your own car: leave \"My own vehicle\".": "مركبة الشركة؟ اخترها هنا. سيارتك الخاصة: اترك \"سيارتي الخاصة\".",
    "Van": "فان", "Lorry": "شاحنة", "Frozen lorry": "شاحنة مبردة", "Fuel tank (litres, optional)": "خزان الوقود (لتر، اختياري)", "Chassis / VIN (optional)": "رقم الشاصي (اختياري)",
    "Colour (optional)": "اللون (اختياري)", "⛽ Fuel": "⛽ الوقود", "Driven this month": "المسافة هذا الشهر",
    "No fuel bills on this vehicle yet": "لا توجد فواتير وقود لهذه المركبة بعد", "Not in the app's stock – it can still go out": "غير موجود في مخزون التطبيق – يمكن إخراجه مع ذلك", "Outside · delivery / on the road": "خارج المستودع · توصيل / في الطريق", "Clock in on LIVE": "تسجيل الحضور مباشر (LIVE)",
    "Go out on LIVE": "الخروج مباشر (LIVE)", "Start LIVE": "ابدأ LIVE", "For work outside a warehouse: delivery, customer site, errand.": "للعمل خارج المستودع: توصيل، موقع عميل، مهمة.",
    "Where are you going? (optional)": "إلى أين أنت ذاهب؟ (اختياري)", "LIVE · outside": "LIVE · خارج المستودع", "See them on the Live map →": "شاهدهم على الخريطة المباشرة ←",
    "📍 See them on the Live map →": "📍 شاهدهم على الخريطة المباشرة ←",
    "📍 While you are on LIVE, your exact location is shared with the office (GPS, about every minute while you move) until you clock out or go back to a warehouse.": "📍 أثناء وجودك على LIVE، تتم مشاركة موقعك الدقيق مع المكتب (GPS، تقريباً كل دقيقة أثناء الحركة) حتى تسجّل الانصراف أو تعود إلى مستودع.",
    "LIVE: your location is shared with the office until you clock out or go back to a warehouse.": "LIVE: تتم مشاركة موقعك مع المكتب حتى تسجّل الانصراف أو تعود إلى مستودع.",
    "LIVE: your location is shared with the office while this app is open. Keep it open on the road.": "LIVE: تتم مشاركة موقعك مع المكتب طالما التطبيق مفتوح. أبقِه مفتوحاً في الطريق.",
    "My time and overtime →": "وقتي والعمل الإضافي ←", "Today": "اليوم", "Normal day": "اليوم العادي", "Overtime": "العمل الإضافي",
    "At": "في", "since": "منذ", "Getting your location…": "جارٍ تحديد موقعك…", "Getting location…": "جارٍ تحديد الموقع…",
    "Checking your location…": "جارٍ التحقق من موقعك…", "Where are you now?": "أين أنت الآن؟", "Choose where you are now.": "اختر مكانك الآن.",
    "No location: choose where you are now.": "لا يوجد موقع: اختر مكانك الآن.", "Same place": "نفس المكان", "Finishing here": "أنهي العمل هنا",
    "Same warehouse": "نفس المستودع", "Move here": "انتقل إلى هنا", "Now at": "الآن في", "Leaving": "مغادرة",
    "Your location shows you at": "موقعك يظهر أنك في", ". Where are you now?": ". أين أنت الآن؟",
    "⏰ Your 10 working hours are finished": "⏰ انتهت ساعات عملك العشر", "Working overtime?": "هل تعمل وقتاً إضافياً؟", "I am finished": "انتهيت", "Sign in again": "سجّل الحضور مرة أخرى",
    "Sign in again now. Overtime counts only from the time you sign in again.": "سجّل الحضور مرة أخرى الآن. يُحتسب العمل الإضافي فقط من وقت تسجيلك مرة أخرى.",
    "You are signed out at": "تم تسجيل انصرافك الساعة", "For overtime, sign in again after that. No sign in = no overtime.": "للعمل الإضافي سجّل الحضور مرة أخرى بعد ذلك. بدون تسجيل = بدون عمل إضافي.",
    "Working overtime? Sign in again below. No sign in = no overtime.": "هل تعمل وقتاً إضافياً؟ سجّل الحضور مرة أخرى أدناه. بدون تسجيل = بدون عمل إضافي.",
    "✅ Overtime is running": "✅ العمل الإضافي محتسب الآن", "Clock out when you finish.": "سجّل الانصراف عند الانتهاء.",
    "Overtime counts only when you sign in again after your 10 hours.": "يُحتسب العمل الإضافي فقط عند تسجيل الحضور مرة أخرى بعد ساعات عملك العشر.",
    "⏰ Signed out after 10 hours ·": "⏰ انصراف تلقائي بعد 10 ساعات ·", "sign in again for OT": "سجّل مرة أخرى للإضافي",
    "All your hours count for overtime, wherever you finish.": "كل ساعاتك تُحتسب للعمل الإضافي، أينما أنهيت عملك.",
    "Clock in on the Home screen when you start work.": "سجّل حضورك من الشاشة الرئيسية عند بدء العمل.",
    "Location is blocked for EZ Staff: allow it in the phone's Settings → Apps → EZ Staff → Permissions → Location":
      "الموقع محظور لتطبيق EZ Staff: اسمح به من إعدادات الهاتف ← التطبيقات ← EZ Staff ← الأذونات ← الموقع",
    "Location is off: turn on Location in the phone's quick settings": "الموقع مغلق: شغّل الموقع من الإعدادات السريعة للهاتف",
    "Location wasn't found in time: turn on Location (and Wi-Fi) and try outside or near a door":
      "لم يتم العثور على الموقع في الوقت المحدد: شغّل الموقع (والواي فاي) وحاول في الخارج أو قرب الباب",
    "Couldn't get the location. Allow location for this app and try again.": "تعذر الحصول على الموقع. اسمح بالموقع لهذا التطبيق وحاول مرة أخرى.",
    "Your location is shared with the office until you clock out.": "موقعك يُشارك مع المكتب حتى تسجل الانصراف.",
    "Live location works in the EZ Staff Android app. On this phone only your clock in and out places are saved.":
      "الموقع المباشر يعمل في تطبيق EZ Staff للأندرويد. على هذا الهاتف يتم حفظ أماكن الحضور والانصراف فقط.",
    "Location is blocked, so the office can't see where you are. Allow it in Settings → Apps → EZ Staff → Permissions → Location.":
      "الموقع محظور، لذلك لا يستطيع المكتب رؤية مكانك. اسمح به من الإعدادات ← التطبيقات ← EZ Staff ← الأذونات ← الموقع.",
    "Live location couldn't start (": "تعذر بدء الموقع المباشر (",
    "Days worked": "أيام العمل", "Hours worked": "ساعات العمل", "Overtime approved": "العمل الإضافي المعتمد",
    "None – Regular shift": "لا يوجد – دوام عادي", "Regular shift": "دوام عادي", "No overtime (Regular)": "بدون عمل إضافي (عادي)",
    "Not for managers / admins": "لا يوجد للمديرين / المسؤولين", "managers / admins": "المديرون / المسؤولون", "None": "لا يوجد",
    "EZ Management doesn't clock in.": "EZ Management لا يسجل الحضور.", "Management: monitors only – number hidden": "الإدارة: مراقبة فقط – الرقم مخفي",
    "Overtime waiting": "العمل الإضافي بانتظار الموافقة", "Overtime approved:": "العمل الإضافي المعتمد:", "Overtime rejected": "تم رفض العمل الإضافي",
    "Worked": "عمل", "worked this month": "ساعات العمل هذا الشهر", "In": "دخول", "Out": "خروج", "In location": "موقع الدخول",
    "Out location": "موقع الخروج", "No location": "لا يوجد موقع", "no location": "لا يوجد موقع", "Location saved": "تم حفظ الموقع",
    "At site (": "في الموقع (", "Sent late (no signal?)": "أُرسل متأخراً (لا توجد شبكة؟)", "Time saved": "تم حفظ الوقت",
    "No time recorded this month": "لا يوجد وقت مسجل هذا الشهر", "No overtime this month": "لا يوجد عمل إضافي هذا الشهر",
    "Shift": "الوردية", "Shifts": "الورديات", "Morning": "صباحي", "Morning shift": "الوردية الصباحية", "Day shift": "الوردية النهارية",
    "Shift changed": "تم تغيير الوردية", "New shift": "وردية جديدة", "+ Add shift": "+ إضافة وردية",
    "Started at": "بدأ في", "Finished at": "انتهى في", "Leave empty if still working.": "اتركه فارغاً إذا كان لا يزال يعمل.",
    "· normal day": "· اليوم العادي", "· overtime after": "· عمل إضافي بعد", "At work now": "في العمل الآن",
    "Time tracking needs the online app": "تتبع الوقت يحتاج إلى التطبيق المتصل",
    ": all hours today count as overtime.": ": كل ساعات اليوم تُحتسب عملاً إضافياً.",
    "Friday": "الجمعة", "Saturday": "السبت", "Sunday": "الأحد", "Monday": "الاثنين", "Tuesday": "الثلاثاء",
    "Wednesday": "الأربعاء", "Thursday": "الخميس", "Public holiday": "عطلة رسمية", "Friday / rest day": "الجمعة / يوم الراحة",

    // ---- overtime (office) ----
    "Who's in": "من في العمل", "Live map": "الخريطة المباشرة", "Overtime to approve": "عمل إضافي للموافقة", "Time entries": "سجلات الوقت",
    "+ Add entry": "+ إضافة سجل", "Live attendance from all warehouses ·": "الحضور المباشر من جميع المستودعات ·",
    "Nobody clocked in": "لا أحد سجل الحضور", "Everyone has clocked in today": "الجميع سجلوا الحضور اليوم", "people": "أشخاص",
    "Approve": "موافقة", "Reject": "رفض", "Approve overtime": "الموافقة على العمل الإضافي", "Reject overtime": "رفض العمل الإضافي",
    "Change overtime": "تعديل العمل الإضافي", "OT approved": "تمت الموافقة على العمل الإضافي", "OT rejected": "تم رفض العمل الإضافي",
    "OT waiting": "عمل إضافي بانتظار الموافقة", "OT asked": "العمل الإضافي المطلوب", "No overtime waiting": "لا يوجد عمل إضافي بانتظار الموافقة",
    "Overtime appears here when staff clock out after their shift.": "يظهر العمل الإضافي هنا عندما ينصرف الموظفون بعد ورديتهم.",
    "Recently decided": "قرارات حديثة", "Reason": "السبب", "Please write the reason.": "يرجى كتابة السبب.",
    "Please write a short reason.": "يرجى كتابة سبب مختصر.", "Hours changed after the decision; please check again.": "تغيرت الساعات بعد القرار؛ يرجى التحقق مجدداً.",
    "Add time": "إضافة وقت", "Add time entry": "إضافة سجل وقت", "Edit time entry": "تعديل سجل الوقت", "Entry deleted": "تم حذف السجل",
    "Enter the date and the clock-in time.": "أدخل التاريخ ووقت الحضور.", "That is more than 20 hours. Check the times.": "هذا أكثر من 20 ساعة. تحقق من الأوقات.",
    "There is nobody else to add time for yet.": "لا يوجد أحد آخر لإضافة وقت له بعد.", "No time entries": "لا توجد سجلات وقت",
    "Added by": "أضافه", "Edited by": "عدّله", "Hours per person and warehouse": "الساعات لكل شخص ومستودع",
    "📍 Turn your location ON": "📍 شغّل الموقع", "Open settings": "فتح الإعدادات", "Live location on duty (everyone)": "الموقع المباشر أثناء الدوام (للجميع)",
    "Your phone's location is switched OFF. Location must stay on during working hours – the office is told when it is off.": "موقع هاتفك مُطفأ. يجب أن يبقى الموقع مُشغّلاً خلال ساعات العمل – يتم إبلاغ المكتب عند إطفائه.",
    "Location is blocked for this app, so the office can't see you. Allow location for this website / app in the phone's Settings – it must stay on during working hours.": "الموقع محظور لهذا التطبيق، لذلك لا يستطيع المكتب رؤيتك. اسمح بالموقع لهذا الموقع / التطبيق من إعدادات الهاتف – يجب أن يبقى مُشغّلاً خلال ساعات العمل.",
    "Location is blocked on this phone, so the office can't see you. Allow location for this app in Settings.": "الموقع محظور على هذا الهاتف، لذلك لا يستطيع المكتب رؤيتك. اسمح بالموقع لهذا التطبيق من الإعدادات.",
    "Your location is shared with the office while this app is open. On iPhone keep the app open – in the Android app it works even when closed.": "تتم مشاركة موقعك مع المكتب ما دام التطبيق مفتوحاً. على الآيفون أبقِ التطبيق مفتوحاً – في تطبيق أندرويد يعمل حتى وهو مغلق.",
    "🔍 Tap to open": "🔍 اضغط للفتح", "Pinch or double-tap to zoom · drag to move": "قرّب بإصبعين أو بنقرتين · اسحب للتحريك", "Fit": "ملاءمة", "Couldn't open the photo file.": "تعذّر فتح ملف الصورة.",
    "🔒 EZ Management – only they change people's access and settings": "🔒 EZ Management – وحدهم يغيّرون صلاحيات الأشخاص وإعداداتهم", "👑 Add a second EZ Management account": "👑 إضافة حساب EZ Management ثانٍ", "Make second EZ Management account": "اجعله حساب EZ Management ثانياً",
    "You have every EZ Management option. Only the main EZ Management account adds or removes EZ Management accounts.": "لديك جميع خيارات EZ Management. حساب EZ Management الرئيسي وحده يضيف حسابات EZ Management أو يزيلها.", "(main EZ Management account)": "(حساب EZ Management الرئيسي)", "(second EZ Management account)": "(حساب EZ Management ثانٍ)",
    "Off duty": "خارج الدوام", "On duty ·": "في الدوام ·", "On duty · no location yet": "في الدوام · لا يوجد موقع بعد", "No signal · last": "لا توجد شبكة · آخر",
    "People on the map": "الأشخاص على الخريطة", "Route": "المسار", "Showing route": "عرض المسار", "No route for this day": "لا يوجد مسار لهذا اليوم",
    "just now": "الآن", "min ago": "دقيقة مضت", "ago": "مضت", "Start": "البداية", "Last": "آخر",
    "The map couldn't load. Check the connection.": "تعذر تحميل الخريطة. تحقق من الاتصال.",
    "Nobody has live location yet. Tick": "لا أحد لديه موقع مباشر بعد. فعّل", "for drivers on the People page.": "للسائقين في صفحة الموظفين.",
    "Live location is shared from the EZ Staff Android app while people are clocked in, if you ticked":
      "يُشارك الموقع المباشر من تطبيق EZ Staff للأندرويد أثناء تسجيل حضور الموظفين، إذا فعّلت",
    "for them on the People page. Tap a person to see their route for the day.": "لهم في صفحة الموظفين. اضغط على شخص لعرض مساره لليوم.",

    // ---- people / settings ----
    "Allow": "سماح", "Allowed": "مسموح", "Turn off": "إيقاف", "Turn on": "تشغيل", "Turned off": "موقوف", "· turned off": "· موقوف",
    "Account allowed": "تم السماح بالحساب", "Account turned off": "تم إيقاف الحساب", "Account re-activated": "تمت إعادة تفعيل الحساب",
    "Fuel allowance": "بدل الوقود", "Live location on duty": "الموقع المباشر أثناء الدوام", "Fuel allowance on": "تم تفعيل بدل الوقود",
    "Fuel allowance off: attendance only": "تم إيقاف بدل الوقود: الحضور فقط", "Live location off": "تم إيقاف الموقع المباشر",
    "Live location on: shared while on duty (Android app)": "تم تفعيل الموقع المباشر: يُشارك أثناء الدوام (تطبيق الأندرويد)",
    "Role changed to": "تم تغيير الدور إلى", "Company settings": "إعدادات الشركة",
    "Everyone who has created an account. New accounts can't use the app until you allow them. Choose each person's role and shift here. Tick Fuel allowance only for people who claim fuel; everyone else uses attendance only.":
      "كل من أنشأ حساباً. لا يمكن للحسابات الجديدة استخدام التطبيق حتى تسمح بها. اختر دور ووردية كل شخص هنا. فعّل بدل الوقود فقط لمن يطالب بالوقود؛ والباقون يستخدمون الحضور فقط.",
    "adds their own fuel bills and claims.": "يضيف فواتير الوقود والمطالبات الخاصة به.",
    "also sees everyone's bills and claims, and verifies claims.": "يرى أيضاً فواتير ومطالبات الجميع، ويتحقق من المطالبات.",
    "also approves claims and marks them paid.": "يوافق أيضاً على المطالبات ويحددها كمدفوعة.",
    "everything, plus allowing people and choosing roles.": "كل شيء، بالإضافة إلى السماح بالأشخاص واختيار الأدوار.",
    "Nobody can verify or approve their own claim.": "لا يمكن لأحد التحقق من مطالبته أو الموافقة عليها بنفسه.",
    "Warehouses, shifts, overtime rules and public holidays.": "المستودعات والورديات وقواعد العمل الإضافي والعطل الرسمية.",
    "Use my location here": "استخدم موقعي هنا", "allowed distance": "المسافة المسموحة", "Save settings": "حفظ الإعدادات",
    "Public holidays": "العطل الرسمية", "Overtime rules (Kuwait Labour Law)": "قواعد العمل الإضافي (قانون العمل الكويتي)",
    "Weekly rest day": "يوم الراحة الأسبوعي", "Normal hours per day (OT after)": "ساعات العمل العادية يومياً (إضافي بعدها)",
    "Count OT in blocks of (min)": "احتساب الإضافي بوحدات (دقيقة)", "Days per month (wage)": "أيام الشهر (للأجر)",
    "Hours per day (wage)": "ساعات اليوم (للأجر)", "Normal day ×": "اليوم العادي ×", "Rest day ×": "يوم الراحة ×", "Public holiday ×": "العطلة الرسمية ×",
    "Enter the holiday date and name.": "أدخل تاريخ العطلة واسمها.",
    "The shift shows when each person is expected to start. Choose it on the People page.": "الوردية تبين متى يُتوقع أن يبدأ كل شخص. اخترها في صفحة الموظفين.",

    // ---- payroll ----
    "Salaries": "الرواتب", "Basic salary": "الراتب الأساسي", "Salary (KD)": "الراتب (د.ك)", "Monthly salary (KD)": "الراتب الشهري (د.ك)",
    "Set salary": "تحديد الراتب", "Salary saved": "تم حفظ الراتب", "Set the salary first": "حدد الراتب أولاً", "Payslip": "قسيمة الراتب",
    "Payslip PDF": "قسيمة الراتب PDF", "Payroll PDF": "كشف الرواتب PDF", "Share payslip": "مشاركة القسيمة",
    "Share payslip on WhatsApp": "مشاركة القسيمة على واتساب", "Total to pay": "الإجمالي المستحق", "Only the admin can see salaries.": "المسؤول فقط يرى الرواتب.",
    "Salaries and payroll are handled by the admin.": "الرواتب يديرها المسؤول.", "Enter the salary in KD.": "أدخل الراتب بالدينار الكويتي.",
    "Tap a name to see that person's month and payslip.": "اضغط على اسم لعرض شهره وقسيمة راتبه.", "← All staff": "→ كل الموظفين",
    "Hourly (KD)": "أجر الساعة (د.ك)", "OT amount (KD)": "مبلغ الإضافي (د.ك)", "Overtime days": "أيام العمل الإضافي",
    "Admin only": "للمسؤول فقط", "My attendance": "حضوري", "Operations overview": "نظرة عامة على العمليات", "Live": "مباشر", "On site": "في الموقع", "Waiting for you": "بانتظارك", "IN today": "دخول اليوم", "OUT today": "خروج اليوم",
    "Needs your action": "بحاجة إلى إجرائك", "✓ All clear – nothing is waiting for you.": "✓ لا شيء بانتظارك.", "Today": "اليوم", "Sites": "المواقع", "Active": "نشط", "Quiet": "هادئ",
    "Staff on site": "الموظفون في الموقع", "Goods IN today": "بضائع داخلة اليوم", "Goods OUT today": "بضائع خارجة اليوم", "Tasks today": "مهام اليوم", "Live activity": "النشاط المباشر", "today": "اليوم",
    "No activity yet today": "لا يوجد نشاط اليوم بعد", "Clock-ins, goods notes and finished tasks show here as they happen.": "يظهر هنا تسجيل الحضور وسندات البضائع والمهام المنجزة فور حدوثها.",
    "Quick actions": "إجراءات سريعة", "Announcement": "إعلان", "Team": "الفريق", "Goods IN": "إدخال بضائع", "Goods OUT": "إخراج بضائع", "Fuel bills and claims from drivers": "فواتير ومطالبات الوقود من السائقين", "Saving photo…": "جارٍ حفظ الصورة…", "🎞 Slider": "🎞 الشريط", "Speed": "السرعة", "Show up to": "عرض حتى", "Photo (optional)": "صورة (اختياري)", "📷 Add photo": "📷 إضافة صورة", "Remove": "إزالة", "Slider updated": "تم تحديث الشريط", "📌 Pinned": "📌 مثبت", "⚠ Important": "⚠ مهم", "📢 Announcement": "📢 إعلان", "Read more →": "اقرأ المزيد ←",
    "📌 Pin it: stays in the slider on everyone's Home screen until you unpin it": "📌 تثبيت: يبقى في الشريط على الشاشة الرئيسية للجميع حتى تلغي التثبيت",
    "⚠ Important: red, shown first, and an urgent pop-up on phones": "⚠ مهم: باللون الأحمر، يظهر أولاً، وتنبيه عاجل على الهواتف", "← Swipe the table to see all columns →": "← اسحب الجدول لرؤية كل الأعمدة →", "Click the table, then use the ← → keys (or Shift + mouse wheel) to see all columns": "اضغط على الجدول ثم استخدم مفاتيح ← → (أو Shift + عجلة الفأرة) لرؤية كل الأعمدة", "Choose your own password": "اختر كلمة المرور الخاصة بك", "New password": "كلمة المرور الجديدة", "Type it again": "اكتبها مرة أخرى",
    "Save my password": "حفظ كلمة المرور", "Change password": "تغيير كلمة المرور", "Password saved ✓": "تم حفظ كلمة المرور ✓", "The two passwords are not the same.": "كلمتا المرور غير متطابقتين.",
    "The password needs at least 6 characters.": "كلمة المرور تحتاج 6 أحرف على الأقل.", "🔑 Reset password": "🔑 إعادة تعيين كلمة المرور", "🔑 Password": "🔑 كلمة المرور", "Forgot their password?": "نسي كلمة المرور؟",
    "Send reset email": "إرسال بريد إعادة التعيين", "Set password": "تعيين كلمة المرور", "Temporary password": "كلمة مرور مؤقتة", "Send on WhatsApp": "إرسال عبر واتساب", "Copy": "نسخ", "Done": "تم", "App version:": "إصدار التطبيق:", "updates by itself": "يتحدث تلقائياً", "Check now": "تحقق الآن", "Tea, sugar & pantry items": "شاي وسكر ومواد مطبخ", "Meals / dinner": "وجبات / عشاء", "Taxi / transport": "تاكسي / مواصلات", "Water / drinks": "مياه / مشروبات",
    "Office supplies": "لوازم مكتبية", "Cleaning supplies": "مواد تنظيف", "Mobile recharge": "شحن رصيد الهاتف", "Pantry: tea, coffee, sugar": "ضيافة: شاي وقهوة وسكر", "🏢 For which warehouse? (tap one or more)": "🏢 لأي مستودع؟ (اختر واحدًا أو أكثر)", "How much for each? (KD)": "كم لكل واحد؟ (د.ك)", "Type the amount for each warehouse.": "اكتب المبلغ لكل مستودع.", "💵 Paid from petty cash": "💵 دُفع من النثرية", "Whose petty cash paid it?": "من عهدة من دُفع؟", "It is saved in this petty cash and claimed from there. No tick = it goes straight for approval.": "يُحفظ في هذه النثرية ويُطالب به منها. بدون علامة = يذهب مباشرة للموافقة.", "Save in petty cash": "حفظ في النثرية",
    "Garbage / waste removal": "إزالة النفايات", "Internet": "إنترنت", "💳 Already saved with “+ Recharge” on the Fuel cards page? Then don’t add it here – it would count twice.": "💳 هل حفظتها بالفعل عبر «+ Recharge» في صفحة بطاقات الوقود؟ إذن لا تضفها هنا – ستُحسب مرتين.", "Fuel card": "بطاقة الوقود", "📊 Report": "📊 تقرير", "Total spent": "إجمالي المصروف", "Staff expenses": "مصروفات الموظفين",
    "Maintenance": "الصيانة", "Entries": "القيود", "By type": "حسب النوع", "By person": "حسب الشخص", "By vehicle": "حسب المركبة", "vehicle service and repairs": "صيانة وإصلاح المركبات", "📁 Staff master file": "📁 الملف الرئيسي للموظفين", "⬇ Excel": "⬇ Excel", "Share Excel": "مشاركة Excel",
    "Everyone (staff, supervisors, managers, admins, HR, CEO) with photo, contact, Civil ID, passport and all details.": "الجميع (الموظفون والمشرفون والمديرون والمسؤولون والموارد البشرية والرئيس التنفيذي) مع الصورة وبيانات الاتصال والبطاقة المدنية والجواز وكل التفاصيل.", "Civil ID, passport and documents": "البطاقة المدنية والجواز والمستندات", "All documents": "كل المستندات", "⬇ Download PDF": "⬇ تنزيل PDF",
    "Share PDF": "مشاركة PDF", "+ Add Civil ID / passport": "+ إضافة بطاقة مدنية / جواز", "⬇ PDF": "⬇ PDF", "⬇ Download my documents (PDF)": "⬇ تنزيل مستنداتي (PDF)", "Making the PDF…": "جارٍ إنشاء ملف PDF…", "Emergency contact": "جهة اتصال الطوارئ", "Not added yet": "لم تتم الإضافة بعد", "Open documents": "فتح المستندات", "Civil ID, residency, passport, licence": "البطاقة المدنية، الإقامة، الجواز، الرخصة",
    "Leave days a year": "أيام الإجازة في السنة", "Access": "الصلاحيات", "Joined": "تاريخ الانضمام", "Allowed by": "سمح به", "Signed up as": "سجّل بصفة", "← Back": "← رجوع", "· details ›": "· التفاصيل ›", "Profile saved ✓": "تم حفظ الملف الشخصي ✓", "Saving…": "جارٍ الحفظ…", "Management / CEO? Skip photo and number": "الإدارة / الرئيس التنفيذي؟ تخطَّ الصورة والرقم", "Undo": "تراجع",
    "Management / CEO account.": "حساب الإدارة / الرئيس التنفيذي.", "Photo and mobile number can be added later on Profile.": "يمكن إضافة الصورة ورقم الهاتف لاحقاً من الملف الشخصي.", "Mobile number (WhatsApp)": "رقم الهاتف (واتساب)", "Team contacts": "أرقام الفريق", "Call or WhatsApp anyone in the team": "اتصل أو راسل أي شخص في الفريق على واتساب",
    "📞 Call": "📞 اتصال", "Tap to call or open WhatsApp. Everyone adds their own number and photo on Profile.": "اضغط للاتصال أو لفتح واتساب. كل شخص يضيف رقمه وصورته من الملف الشخصي.",
    "Search name or number…": "ابحث بالاسم أو الرقم…", "No number yet": "لا يوجد رقم بعد", "No contacts yet": "لا توجد جهات اتصال بعد", "Nobody found": "لم يتم العثور على أحد",
    "People appear here once they add their mobile number on Profile.": "يظهر الأشخاص هنا عندما يضيفون رقم هاتفهم في الملف الشخصي.", "Country code": "رمز الدولة", "Please enter your mobile number (at least 8 digits).": "يرجى إدخال رقم هاتفك (8 أرقام على الأقل).", "Add your photo": "أضف صورتك", "Take a photo or choose one": "التقط صورة أو اختر واحدة", "Please add your profile photo (take one or choose one).": "يرجى إضافة صورتك الشخصية (التقط صورة أو اختر واحدة).",
    "Civil ID and documents": "البطاقة المدنية والمستندات", "🪪 My documents": "🪪 مستنداتي",
    "Add your Civil ID (front and back), residency, passport and licence with expiry dates. Only you and the office can see them.": "أضف بطاقتك المدنية (الأمام والخلف) والإقامة وجواز السفر والرخصة مع تواريخ الانتهاء. لا يراها إلا أنت والمكتب.", "Civil ID card": "البطاقة المدنية", "Civil ID card photo": "صورة البطاقة المدنية", "Front": "الأمام", "Back (optional)": "الخلف (اختياري)",
    "Change front": "تغيير الأمام", "Change back": "تغيير الخلف", "View ID": "عرض البطاقة", "Civil ID photo saved": "تم حفظ صورة البطاقة المدنية", "No ID photo yet": "لا توجد صورة بطاقة بعد",
    "They can add it on their Profile.": "يمكنهم إضافتها من ملفهم الشخصي.", "Only you, managers and admins can see it.": "لا يراها إلا أنت والمديرون والمسؤولون.",
    "Take a photo with the camera or choose one from your phone. You can also add it later on your Profile.": "التقط صورة بالكاميرا أو اختر صورة من هاتفك. يمكنك أيضاً إضافتها لاحقاً من ملفك الشخصي.",
    "Employee ID (if you know it)": "الرقم الوظيفي (إن كنت تعرفه)", "Please enter your full name.": "يرجى إدخال اسمك الكامل.", "Please enter your mobile number.": "يرجى إدخال رقم هاتفك.",
    "Please add a photo of the front of your Civil ID.": "يرجى إضافة صورة الوجه الأمامي للبطاقة المدنية.", "Set by the office": "يحددها المكتب", "Not set yet": "لم يحدد بعد", "Employee ID saved": "تم حفظ الرقم الوظيفي", "Please complete your profile:": "يرجى إكمال ملفك الشخصي:", "Complete profile": "إكمال الملف الشخصي",
    "Your photo": "صورتك", "Helps the office know who is who.": "تساعد المكتب على معرفة كل شخص.", "Add photo": "إضافة صورة", "Change photo": "تغيير الصورة", "Photo saved": "تم حفظ الصورة",
    "Mobile number": "رقم الهاتف", "Civil ID number": "رقم البطاقة المدنية", "Nationality": "الجنسية", "Emergency contact name": "اسم جهة الاتصال للطوارئ",
    "Emergency contact phone": "هاتف الطوارئ", "First and last name": "الاسم الأول والأخير", "The Civil ID number has 12 digits.": "رقم البطاقة المدنية مكون من 12 رقماً.",
    "Please check the mobile number.": "يرجى التحقق من رقم الهاتف.", "Please check the emergency contact phone.": "يرجى التحقق من هاتف الطوارئ.", "Always the latest (auto update)": "دائماً أحدث إصدار (تحديث تلقائي)", "Only this version": "هذا الإصدار فقط", "Always the latest version (auto update) ✓": "دائماً أحدث إصدار (تحديث تلقائي) ✓", "CEO": "الرئيس التنفيذي", "HR": "الموارد البشرية", "EZ Management, CEO and HR only": "لـ EZ Management والرئيس التنفيذي والموارد البشرية فقط",
    "Salaries and payroll are seen only by EZ Management, the CEO and HR.": "الرواتب وكشف الرواتب يراها EZ Management والرئيس التنفيذي والموارد البشرية فقط.",
    "CEO – approves overtime, payroll and salaries": "الرئيس التنفيذي – يعتمد العمل الإضافي والرواتب وكشف الرواتب",
    "HR – adds overtime to payroll, sets salaries": "الموارد البشرية – تضيف العمل الإضافي للرواتب وتحدد الرواتب", "Office only": "للمكتب فقط",

    // ---- fuel bills ----
    "Fuel bill": "فاتورة وقود", "Fuel bills": "فواتير الوقود", "Add fuel bill": "إضافة فاتورة وقود", "Edit fuel bill": "تعديل فاتورة الوقود",
    "Save bill": "حفظ الفاتورة", "Bill saved": "تم حفظ الفاتورة", "Bill deleted": "تم حذف الفاتورة", "Bill photo": "صورة الفاتورة",
    "Take photo": "التقاط صورة", "Fuel station": "محطة الوقود", "Fuel Station": "محطة الوقود", "Fuel date": "تاريخ التعبئة",
    "Odometer": "عداد المسافة", "Odometer (km)": "عداد المسافة (كم)", "Litres": "اللترات", "Amount": "المبلغ", "Amount (KD)": "المبلغ (د.ك)",
    "Distance": "المسافة", "Distance driven": "المسافة المقطوعة", "Mileage": "استهلاك الوقود", "Average mileage": "متوسط الاستهلاك",
    "Fuel this month": "الوقود هذا الشهر", "Km this month": "الكيلومترات هذا الشهر", "Last odometer": "آخر قراءة للعداد",
    "Latest bills": "أحدث الفواتير", "No bills yet": "لا توجد فواتير بعد", "No fuel bills yet": "لا توجد فواتير وقود بعد",
    "No bills this month": "لا توجد فواتير هذا الشهر", "No bills": "لا توجد فواتير", "No new bills": "لا توجد فواتير جديدة",
    "New bills (not claimed yet)": "فواتير جديدة (لم يُطالب بها بعد)", "Not claimed yet": "لم يُطالب بها بعد", "not claimed yet": "لم يُطالب بها بعد",
    "Lay the bill flat in good light.": "ضع الفاتورة بشكل مستوٍ في إضاءة جيدة.", "This is your first bill.": "هذه فاتورتك الأولى.",
    "Odometer is not higher than the previous fill-up.": "قراءة العداد ليست أعلى من التعبئة السابقة.",
    "The date can't be in the future.": "لا يمكن أن يكون التاريخ في المستقبل.",
    "Tap \"Add bill\" after you fill up, and take a photo of the bill.": "اضغط \"إضافة فاتورة\" بعد التعبئة، والتقط صورة للفاتورة.",
    "Add each fuel bill when you fill up.": "أضف كل فاتورة وقود عند التعبئة.", "No photo": "لا توجد صورة",
    "km since the previous bill": "كم منذ الفاتورة السابقة", "since the last bill": "منذ الفاتورة الأخيرة", "Last bill:": "آخر فاتورة:",
    "Fuel allowance is not enabled for your account": "بدل الوقود غير مفعّل لحسابك",

    // ---- claims ----
    "Claim": "المطالبة", "New claim": "مطالبة جديدة", "Create claim": "إنشاء مطالبة", "Create claim & PDF": "إنشاء مطالبة و PDF",
    "My claims": "مطالباتي", "Next claim": "المطالبة التالية", "Next claim · new bills": "المطالبة التالية · فواتير جديدة",
    "Ready to claim": "جاهز للمطالبة", "ready to claim": "جاهز للمطالبة", "Claim created": "تم إنشاء المطالبة", "Claim created ✓": "تم إنشاء المطالبة ✓",
    "Claim deleted": "تم حذف المطالبة", "Claim approved": "تمت الموافقة على المطالبة", "Claim rejected": "تم رفض المطالبة",
    "Claim verified": "تم التحقق من المطالبة", "Claim updated": "تم تحديث المطالبة", "Claim not found": "المطالبة غير موجودة",
    "Submitted": "مُقدّمة", "Verified": "تم التحقق", "Approved": "تمت الموافقة", "Paid": "مدفوعة", "Returned": "مُعادة", "Rejected": "مرفوضة",
    "Waiting": "بالانتظار", "Waiting for payment": "بانتظار الدفع", "Returned to driver": "أُعيدت للسائق", "Return to driver": "إعادة للسائق",
    "Verify": "تحقق", "Verify claim": "التحقق من المطالبة", "Approve claim": "الموافقة على المطالبة", "Reject claim": "رفض المطالبة",
    "Mark as paid": "تحديد كمدفوعة", "Marked as paid": "تم التحديد كمدفوعة", "Download PDF": "تنزيل PDF", "Share PDF": "مشاركة PDF",
    "Share on WhatsApp": "مشاركة على واتساب", "Preparing PDF…": "جارٍ تجهيز PDF…", "Monthly report": "التقرير الشهري",
    "Monthly reports": "التقارير الشهرية", "Fuel claims": "مطالبات الوقود", "Signature": "التوقيع", "Sign here": "وقّع هنا", "Approved by (signature on the report)": "اعتمده (التوقيع على التقرير)", "Nobody chosen": "لم يتم اختيار أحد", "Prepared by": "أعدّه", "The name goes under the signature line, with the company stamp. They sign the printed paper with a pen.": "يظهر الاسم تحت خط التوقيع مع ختم الشركة. ويوقّع الشخص على الورقة المطبوعة بالقلم.", "✔ My saved signature": "✔ توقيعي المحفوظ", "✍️ Sign on the screen": "✍️ التوقيع على الشاشة", "🖊️ With pen on paper": "🖊️ بالقلم على الورق", "The signature line stays open. Download the PDF, print it and sign with a pen. You can add a photo of the signed paper to this leave later.": "يبقى مكان التوقيع فارغاً. حمّل ملف PDF واطبعه ووقّعه بالقلم. يمكنك إضافة صورة الورقة الموقّعة إلى هذه الإجازة لاحقاً.", "🖊️ Signed with pen on paper: print the PDF and sign it.": "🖊️ التوقيع بالقلم على الورق: اطبع ملف PDF ووقّعه.",
    "Sign here with your finger": "وقّع هنا بإصبعك", "Sign again": "التوقيع مجدداً", "Clear signature": "مسح التوقيع", "Save signature": "حفظ التوقيع",
    "Signature saved": "تم حفظ التوقيع", "Please sign first.": "يرجى التوقيع أولاً.", "Remarks": "ملاحظات", "Remarks (optional)": "ملاحظات (اختياري)",
    "Period": "الفترة", "Period from": "من", "Period to": "إلى", "Submission date": "تاريخ التقديم", "Receipts": "الإيصالات",
    "Total litres": "مجموع اللترات", "Total amount": "المبلغ الإجمالي", "KD claimed": "المبلغ المطالب (د.ك)", "KD paid": "المدفوع (د.ك)",
    "Review & sign": "المراجعة والتوقيع", "Submit claim": "تقديم المطالبة", "Submitting…": "جارٍ التقديم…", "Creating…": "جارٍ الإنشاء…",
    "Tick the declaration to confirm.": "ضع علامة على الإقرار للتأكيد.", "Driver declaration": "إقرار السائق",
    "I confirm that all fuel receipts listed above relate to the company vehicle and that the information provided is correct. All original receipts are attached.":
      "أقر بأن جميع إيصالات الوقود المذكورة أعلاه تخص مركبة الشركة وأن المعلومات المقدمة صحيحة. جميع الإيصالات الأصلية مرفقة.",
    "Now send the PDF to the office on WhatsApp.": "الآن أرسل ملف PDF إلى المكتب على واتساب.",
    "Your last claim is done. Start adding bills for the next one.": "تمت مطالبتك الأخيرة. ابدأ بإضافة فواتير للمطالبة التالية.",
    "Delete this claim?": "حذف هذه المطالبة؟", "Keep it": "إبقاؤها", "Its bills go back to the bills list.": "تعود فواتيرها إلى قائمة الفواتير.",
    "Waiting for the admin to check and approve it.": "بانتظار أن يراجعها المسؤول ويوافق عليها.", "Returned for correction.": "أُعيدت للتصحيح.",
    "Office note:": "ملاحظة المكتب:", "Fix and resubmit": "تصحيح وإعادة تقديم", "Claims to verify and approve": "مطالبات للتحقق والموافقة",
    "No claims yet": "لا توجد مطالبات بعد", "No claims": "لا توجد مطالبات", "Recent claims": "المطالبات الأخيرة",
    "Your saved signature is added to the claim.": "يُضاف توقيعك المحفوظ إلى المطالبة.",
    "Vehicle": "المركبة", "Driver name": "اسم السائق", "Mark as not paid": "إلغاء الدفع", "Not paid yet": "لم تُدفع بعد",
    "bills ready. You can create a claim now.": "فواتير جاهزة. يمكنك إنشاء مطالبة الآن.", "more needed": "مطلوبة أكثر",

    // ---- misc messages ----
    "Please fill in the highlighted fields.": "يرجى تعبئة الحقول المحددة.", "Please fill in all four details.": "يرجى تعبئة البيانات الأربعة.",
    "Couldn't save the file.": "تعذر حفظ الملف.", "Download cancelled": "تم إلغاء التنزيل", "Saved to Downloads:": "تم الحفظ في التنزيلات:",
    "Couldn't make the PDF:": "تعذر إنشاء PDF:", "You don't have permission to do that.": "ليست لديك صلاحية للقيام بذلك.",
    "No internet connection. Try again when you're online.": "لا يوجد اتصال بالإنترنت. حاول مجدداً عند الاتصال.",
    "Wrong email or password.": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "An account with this email already exists. Sign in instead.": "يوجد حساب بهذا البريد الإلكتروني. سجّل الدخول بدلاً من ذلك.",
    "Use a password with at least 6 characters.": "استخدم كلمة مرور من 6 أحرف على الأقل.",
    "That email address doesn't look right.": "عنوان البريد الإلكتروني غير صحيح.", "Something went wrong.": "حدث خطأ ما.",
    "Couldn't save the time. Check that your phone's date and time are set to automatic, then try again.":
      "تعذر حفظ الوقت. تأكد أن تاريخ ووقت الهاتف مضبوطان تلقائياً، ثم حاول مجدداً.",
    "Too many tries. Wait a minute and try again.": "محاولات كثيرة. انتظر دقيقة وحاول مجدداً.",
    "No account with that email. Create one first.": "لا يوجد حساب بهذا البريد. أنشئ حساباً أولاً.",

    // ---- more screens ----
    "Fuel Expense Claims": "مطالبات مصاريف الوقود", "Submit fuel receipts, track approval and get reimbursed.": "قدّم إيصالات الوقود وتابع الموافقة واسترد المبلغ.",
    "Staff app": "تطبيق الموظفين", "Attendance, overtime and fuel claims for EZ Storage staff.": "الحضور والعمل الإضافي ومطالبات الوقود لموظفي EZ Storage.",
    ") was created. The admin needs to allow it before you can use the app. This page opens by itself once you are allowed.":
      ") تم إنشاؤه. يجب أن يسمح به المسؤول قبل أن تتمكن من استخدام التطبيق. ستفتح هذه الصفحة تلقائياً عند السماح.",
    "Admin dashboard": "لوحة تحكم المسؤول", "Supervisor dashboard": "لوحة تحكم المشرف", "Manager dashboard": "لوحة تحكم المدير", "CEO dashboard": "لوحة تحكم الرئيس التنفيذي", "HR dashboard": "لوحة تحكم الموارد البشرية",
    "Live from everyone using the app": "مباشر من جميع مستخدمي التطبيق", "Drivers": "السائقون", "To verify": "للتحقق",
    "Verified, to approve": "تم التحقق، بانتظار الموافقة", "Approved, to pay": "تمت الموافقة، بانتظار الدفع", "To approve": "للموافقة", "To pay": "للدفع",
    "Bills (Excel)": "الفواتير (Excel)", "Claims (Excel)": "المطالبات (Excel)", "Excel (CSV)": "Excel (CSV)", "Export Excel (CSV)": "تصدير Excel (CSV)",
    "No drivers yet": "لا يوجد سائقون بعد", "Drivers appear here once they create their account in the app.": "يظهر السائقون هنا بعد إنشاء حساباتهم في التطبيق.",
    "All claims": "كل المطالبات", "Nothing waiting for you": "لا يوجد شيء بانتظارك", "New claims from drivers appear here straight away.": "تظهر المطالبات الجديدة من السائقين هنا فوراً.",
    "Live attendance from all warehouses": "الحضور المباشر من جميع المستودعات",
    "Live location is shared from the EZ Staff Android app while people are clocked in, if you ticked": "يُشارك الموقع المباشر من تطبيق EZ Staff للأندرويد أثناء تسجيل حضور الموظفين، إذا فعّلت",
    "claims": "مطالبات", "claim": "مطالبة", "approved only": "المعتمد فقط", "not included yet": "غير مشمول بعد",
    "Salary + approved overtime": "الراتب + العمل الإضافي المعتمد", "in the table.": "في الجدول.", "Salary KD": "الراتب د.ك", "Hourly KD": "أجر الساعة د.ك",
    "OT h": "إضافي س", "Friday h": "الجمعة س", "Holiday h": "العطلة س", "OT KD": "الإضافي د.ك", "Total KD": "المجموع د.ك",
    "Stand at the warehouse and tap": "قف في المستودع واضغط",
    ". If someone clocks in or out further away than the": ". إذا سجّل أحد الحضور أو الانصراف أبعد من",
    ", the supervisor sees a warning (it doesn't block them). Use a bigger distance for large sites.": "، يرى المشرف تحذيراً (لا يمنعه). استخدم مسافة أكبر للمواقع الكبيرة.",
    "Allowed distance (metres)": "المسافة المسموحة (متر)", "Name": "الاسم", "Location": "الموقع", "Not set": "غير محدد",
    "Not set yet. You sign once, on your first claim.": "غير محدد بعد. توقّع مرة واحدة في أول مطالبة.", "Add signature": "إضافة توقيع",
    "iPhone:": "آيفون:", "Android:": "أندرويد:", "open this page in Safari → tap Share →": "افتح هذه الصفحة في Safari ← اضغط مشاركة ←",
    "install the EZ Staff app, or in Chrome tap ⋮ →": "ثبّت تطبيق EZ Staff، أو في Chrome اضغط ⋮ ←", "System": "تلقائي",
    "now": "الآن", "a day": "يومياً", "overtime after": "عمل إضافي بعد", "Ref.": "مرجع", "Example data": "بيانات تجريبية",
    "Salary": "الراتب", "Hourly": "أجر الساعة", "OT": "إضافي", "Holiday": "عطلة", "Rest day": "يوم الراحة",
    "Person": "الشخص", "Staff member": "الموظف", "All staff": "كل الموظفين", "hours": "ساعات", "days": "أيام",
    "Overtime = hours worked in a day beyond the normal hours, wherever the person worked. On the rest day and public holidays every hour worked is overtime. Hourly wage = salary ÷ days per month ÷ hours per day.":
      "العمل الإضافي = ساعات العمل في اليوم بعد الساعات العادية، أينما عمل الشخص. في يوم الراحة والعطل الرسمية كل ساعة عمل تعتبر إضافية. أجر الساعة = الراتب ÷ أيام الشهر ÷ ساعات اليوم.",
    "without a salary. Tap": "بدون راتب. اضغط",
    // ---- warehouse ----
    "Warehouse IN/OUT": "المستودع دخول/خروج", "Warehouse IN/OUT (included)": "المستودع دخول/خروج (مشمول)", "Supervisors and managers always have the warehouse": "المشرفون والمدراء لديهم المستودع دائماً", "Warehouse IN/OUT on": "تم تفعيل المستودع دخول/خروج", "Warehouse IN/OUT off": "تم إيقاف المستودع دخول/خروج",
    "Goods IN and OUT notes for every warehouse.": "سندات دخول وخروج البضائع لكل المستودعات.", "+ Goods IN": "+ دخول بضائع", "+ Goods OUT": "+ خروج بضائع",
    "📋 Item master": "📋 سجل الأصناف", "Item master": "سجل الأصناف", "Choose a customer to see their item list. It is the same list as on the customer page.": "اختر عميلاً لعرض قائمة أصنافه. وهي نفس القائمة الموجودة في صفحة العميل.", "Search customer, item code, name or barcode": "ابحث عن عميل أو رمز صنف أو اسم أو باركود",
    "Customers": "العملاء", "Goods IN": "دخول بضائع", "Goods OUT": "خروج بضائع", "IN volume": "حجم الدخول", "OUT volume": "حجم الخروج", "notes": "سندات",
    "Notes": "السندات", "No notes": "لا توجد سندات", "Loading…": "جارٍ التحميل…", "All warehouses": "كل المستودعات", "All customers": "كل العملاء",
    "Search note, vehicle, container, item…": "ابحث عن سند، مركبة، حاوية، صنف…",
    "Tap + Goods IN when goods arrive, or + Goods OUT when they leave.": "اضغط + دخول بضائع عند وصول البضائع، أو + خروج بضائع عند خروجها.",
    "Goods received into the warehouse.": "بضائع مستلمة في المستودع.", "Goods delivered or collected from the warehouse.": "بضائع مسلّمة أو مستلمة من المستودع.",
    "Customer": "العميل", "+ New customer": "+ عميل جديد", "New customer": "عميل جديد", "Edit customer": "تعديل العميل",
    "Container number (optional)": "رقم الحاوية (اختياري)", "Customer reference / DO / PO (optional)": "مرجع العميل / أمر التسليم / أمر الشراء (اختياري)",
    "Delivered by (driver name)": "سلّمها (اسم السائق)", "Collected by (driver name)": "استلمها (اسم السائق)", "Goods": "البضائع",
    "Sizes in cm · CBM and SQM are worked out for you": "المقاسات بالسنتيمتر · يتم حساب المتر المكعب والمتر المربع تلقائياً",
    "Description (goods, marks)": "الوصف (البضائع، العلامات)", "Package": "العبوة", "Qty": "الكمية", "L cm": "الطول سم", "W cm": "العرض سم", "H cm": "الارتفاع سم", "CBM of 1 package": "CBM للعبوة الواحدة", "Type the sizes, or only the CBM. On Goods IN it is multiplied by the quantity.": "اكتب المقاسات أو CBM فقط. عند الإدخال يُضرب في الكمية.", "Worked out from the sizes. To type the CBM yourself, clear a size.": "محسوب من المقاسات. لكتابة CBM بنفسك امسح أحد المقاسات.",
    "Pallet": "طبلية", "Box": "صندوق", "Crate": "قفص", "Carton (small)": "كرتون (صغير)", "Carton (medium)": "كرتون (وسط)", "Carton (large)": "كرتون (كبير)",
    "Container 20ft": "حاوية 20 قدم", "Container 40ft": "حاوية 40 قدم", "Other": "أخرى", "+ Add line": "+ إضافة سطر", "Lines": "الأسطر", "Total qty": "مجموع الكمية",
    "Total CBM": "مجموع المتر المكعب", "Total SQM": "مجموع المتر المربع", "Notes (optional)": "ملاحظات (اختياري)",
    "Condition of goods, seal numbers, damages…": "حالة البضائع، أرقام الأختام، الأضرار…", "Driver / customer handing over": "السائق / العميل المسلِّم",
    "Driver / customer receiving": "السائق / العميل المستلِم", "Name (if not the driver above)": "الاسم (إذا لم يكن السائق أعلاه)",
    "Driver / customer signs here (optional)": "يوقّع السائق / العميل هنا (اختياري)", "Tip: add your signature in Profile and it goes on every note.": "نصيحة: أضف توقيعك في الملف الشخصي ليظهر على كل سند.",
    "Save note": "حفظ السند", "Note not found": "السند غير موجود", "Goods received": "بضائع مستلمة", "Goods delivered": "بضائع مسلّمة", "Contact": "التواصل",
    "Vehicle number": "رقم المركبة", "Container number": "رقم الحاوية", "Customer reference": "مرجع العميل", "Delivered by": "سلّمها", "Collected by": "استلمها",
    "Received by": "استلمها", "Issued by": "صرفها", "Description": "الوصف", "Signatures": "التواقيع", "No signature": "لا يوجد توقيع", "Delete note": "حذف السند",
    "Note deleted": "تم حذف السند", "Changes saved": "تم حفظ التغييرات", "Customer saved": "تم حفظ العميل", "Customer / company name": "اسم العميل / الشركة",
    "Contact person": "الشخص المسؤول", "Phone": "الهاتف", "Email (optional)": "البريد الإلكتروني (اختياري)", "CR / Civil ID (optional)": "السجل التجاري / البطاقة المدنية (اختياري)",
    "Address (optional)": "العنوان (اختياري)", "Active customer": "عميل نشط", "Email": "البريد الإلكتروني", "Address": "العنوان", "CR / Civil ID": "السجل التجاري / البطاقة المدنية",
    "Active": "نشط", "Inactive": "غير نشط", "All notes": "كل السندات", "No notes yet": "لا توجد سندات بعد", "Customer not found": "العميل غير موجود",
    "No customers yet": "لا يوجد عملاء بعد", "No matching customers": "لا يوجد عملاء مطابقون", "Tap + New customer to add one.": "اضغط + عميل جديد لإضافة عميل.",
    "Search name, contact, phone…": "ابحث بالاسم، الشخص، الهاتف…", "No contact details": "لا توجد بيانات تواصل",
    "Everyone whose goods you keep. Tap a customer for their details and all their IN / OUT notes.": "كل من تحتفظ ببضائعهم. اضغط على عميل لعرض بياناته وكل سندات الدخول والخروج.",
    "Please enter the customer's name.": "يرجى إدخال اسم العميل.", "Warehouse is not switched on for your account": "المستودع غير مفعّل لحسابك",
    "Ask the admin to tick Warehouse IN/OUT for you on the People page.": "اطلب من المسؤول تفعيل المستودع دخول/خروج لك في صفحة الموظفين.",
    "Only the person who made this note, or the office, can change it.": "فقط من أنشأ السند أو المكتب يمكنه تعديله.",
    "No connection: a new IN/OUT note needs internet to get its number. Try again when online.": "لا يوجد اتصال: السند الجديد يحتاج إلى الإنترنت للحصول على رقمه. حاول مجدداً عند الاتصال.",
    "Notes older than 3 months open from the customer's page.": "السندات الأقدم من 3 أشهر تُفتح من صفحة العميل.", "Made by": "أنشأه", "Keep it": "إبقاؤه", "Delete": "حذف",
    "Damaged": "تالف", "Damaged qty": "الكمية التالفة", "What is wrong": "نوع الضرر", "Damage photo": "صورة الضرر", "Choose": "اختر",
    "Crushed / dented": "مسحوق / منبعج", "Wet / water damage": "مبلل / تلف بالماء", "Torn / open packing": "ممزق / تغليف مفتوح", "Broken": "مكسور",
    "Missing / short": "مفقود / ناقص", "Scratched": "مخدوش", "Leaking": "يسرّب", "⚠ Damaged": "⚠ تالف", "⚠ Damage report": "⚠ تقرير الأضرار",
    "Damage details (e.g. 3 cartons crushed at the bottom, found on arrival)": "تفاصيل الضرر (مثال: 3 كراتين مسحوقة في الأسفل، وُجدت عند الوصول)",
    "No damage photos": "لا توجد صور للضرر", "Damage photo": "صورة الضرر", "New damage photo": "صورة ضرر جديدة",
        "Delivered by (optional)": "سلّمها (اختياري)", "Collected by (optional)": "استلمها (اختياري)", "— Not needed —": "— غير مطلوب —",
    "Customer's own person / other (type name)": "شخص من طرف العميل / آخر (اكتب الاسم)", "Our staff": "موظفونا", "🏭 Production date": "🏭 تاريخ الإنتاج", "Production date": "تاريخ الإنتاج", "Production": "الإنتاج", "printed on the goods": "المطبوع على البضاعة", "Cost / service": "التكلفة / الخدمة", "🔁 Under service contract / warranty": "🔁 ضمن عقد صيانة / ضمان", "🆓 Free – no cost": "🆓 مجاني – بدون تكلفة", "💰 Paid job": "💰 عمل مدفوع", "❓ Not decided yet": "❓ لم يُحدد بعد", "Contract / warranty with (optional)": "العقد / الضمان مع (اختياري)", "Company you know (optional)": "شركة تعرفها (اختياري)", "Name of the person": "اسم الشخص",
    "Name (if not the person above)": "الاسم (إذا لم يكن الشخص أعلاه)",
        "Reports": "التقارير", "Daily movement": "الحركة اليومية", "Customers": "العملاء", "No goods IN or OUT on this day.": "لا يوجد دخول أو خروج بضائع في هذا اليوم.",
    "Share daily report": "مشاركة التقرير اليومي", "Daily report PDF": "التقرير اليومي PDF", "Movement reports": "تقارير الحركة",
    "Every Goods IN and OUT in a month, for all customers or one customer. Share the PDF on WhatsApp.": "كل دخول وخروج البضائع في الشهر، لكل العملاء أو لعميل واحد. شارك ملف PDF على واتساب.",
    "Net volume": "صافي الحجم", "IN minus OUT this month": "الدخول ناقص الخروج هذا الشهر", "Share report on WhatsApp": "مشاركة التقرير على واتساب",
    "Monthly report PDF": "التقرير الشهري PDF", "Monthly report": "التقرير الشهري", "By customer": "حسب العميل", "No movement": "لا توجد حركة",
    "IN notes": "سندات الدخول", "IN pcs": "قطع الدخول", "IN CBM": "متر مكعب دخول", "OUT notes": "سندات الخروج", "OUT pcs": "قطع الخروج", "OUT CBM": "متر مكعب خروج",
    "All notes": "كل السندات", "Today": "اليوم",
        "Photo proof (required)": "إثبات بالصورة (مطلوب)", "Take a photo of the receipt. No receipt? Photograph the repair, the damaged part or the place instead.": "صوّر الإيصال. لا يوجد إيصال؟ صوّر الإصلاح أو القطعة التالفة أو المكان بدلاً منه.",
        "New tasks, approvals, decisions and announcements pop up on this phone, also when the app is closed (checked about every 15 minutes).": "تظهر المهام الجديدة والموافقات والقرارات والإعلانات كإشعار على هذا الهاتف، حتى عندما يكون التطبيق مغلقاً (يتم التحقق كل 15 دقيقة تقريباً).",
        "Check now": "تحقق الآن", "Checking for new notifications…": "جارٍ التحقق من الإشعارات الجديدة…",
        "Notifications": "الإشعارات", "To do": "للإنجاز", "Updates": "التحديثات", "last 30 days": "آخر 30 يوماً", "Open": "فتح",
    "Nothing waiting for you": "لا يوجد شيء بانتظارك", "No updates yet": "لا توجد تحديثات بعد", "Announcements": "الإعلانات", "+ New": "+ جديد",
    "Messages from the office to staff.": "رسائل من المكتب إلى الموظفين.", "No announcements": "لا توجد إعلانات", "Ended": "منتهية",
    "Send a message to staff": "أرسل رسالة للموظفين", "Messages from the office": "رسائل من المكتب", "New announcement": "إعلان جديد", "Edit announcement": "تعديل الإعلان",
    "Title": "العنوان", "Message": "الرسالة", "Who sees it": "من يراه", "Everyone": "الجميع", "Staff and drivers": "الموظفون والسائقون", "Office only": "المكتب فقط",
    "Show until (optional)": "عرض حتى (اختياري)", "Pin at the top of everyone's Home screen": "تثبيت في أعلى الشاشة الرئيسية للجميع", "Send": "إرسال",
    "Announcement sent": "تم إرسال الإعلان", "Delete this announcement?": "حذف هذا الإعلان؟", "Please write a title.": "يرجى كتابة عنوان.",
    "vehicle needs attention": "مركبة تحتاج انتباه", "vehicles need attention": "مركبات تحتاج انتباه", "expense to verify": "مصروف للتحقق", "expenses to verify": "مصاريف للتحقق",
    "expense to approve or pay": "مصروف للموافقة أو الدفع", "expenses to approve or pay": "مصاريف للموافقة أو الدفع", "overtime day to approve": "يوم عمل إضافي للموافقة",
    "overtime days to approve": "أيام عمل إضافي للموافقة", "fuel claim to verify": "مطالبة وقود للتحقق", "fuel claims to verify": "مطالبات وقود للتحقق",
    "fuel claim to approve": "مطالبة وقود للموافقة", "fuel claims to approve": "مطالبات وقود للموافقة", "new account waiting to be allowed": "حساب جديد بانتظار السماح",
    "new accounts waiting to be allowed": "حسابات جديدة بانتظار السماح", "min ago": "دقيقة مضت", "h ago": "ساعة مضت",
        "Tasks": "المهام", "My tasks": "مهامي", "My tasks today": "مهامي اليوم", "+ New task": "+ مهمة جديدة", "New task": "مهمة جديدة", "Edit task": "تعديل المهمة",
    "Give work to staff, see when it is done": "أعطِ العمل للموظفين وتابع إنجازه", "Work the office gave you": "عمل كلفك به المكتب",
    "Give work to staff and see when it is started and done.": "أعطِ العمل للموظفين وتابع بدايته وإنجازه.", "Work the office gave you. Tap Start when you begin and Done when it is finished.": "عمل كلفك به المكتب. اضغط بدء عند البدء وتم عند الانتهاء.",
    "Start": "بدء", "Done": "تم", "Started": "بدأت", "To do / started": "للإنجاز / بدأت", "Overdue": "متأخرة", "Overdue (all days)": "متأخرة (كل الأيام)", "No tasks": "لا توجد مهام",
    "Nothing to do right now": "لا يوجد شيء الآن", "Done recently": "أُنجزت مؤخراً", "Tap + New task to give someone work.": "اضغط + مهمة جديدة لتكليف أحد بعمل.",
    "Share day on WhatsApp": "مشاركة اليوم على واتساب", "Day PDF": "اليوم PDF", "When": "متى", "Who": "من", "Place / customer": "المكان / العميل", "Priority": "الأولوية",
    "Urgent": "عاجل", "Normal": "عادي", "Given by": "كلّف بها", "Done report": "تقرير الإنجاز", "Cancel task": "إلغاء المهمة", "Reopen": "إعادة فتح", "Copy as new": "نسخ كمهمة جديدة",
    "Delete task": "حذف المهمة", "What needs to be done": "ما المطلوب إنجازه", "Time (optional)": "الوقت (اختياري)", "Warehouse (optional)": "المستودع (اختياري)",
    "Place / customer (optional)": "المكان / العميل (اختياري)", "Photo needed when done": "صورة مطلوبة عند الإنجاز", "Who does it": "من ينفذها", "Search staff…": "ابحث عن موظف…",
    "Give task": "تكليف بالمهمة", "✅ Mark as done · send photo proof": "✅ تحديد كمنجزة · إرسال صورة الإثبات", "✅ Mark as done": "✅ تحديد كمنجزة", "▶ I started it": "▶ بدأت العمل",
    "⭐ Responsible person (finishes it and sends the photo)": "⭐ الشخص المسؤول (ينجزها ويرسل الصورة)", "— anyone of them —": "— أي واحد منهم —", "⭐ responsible": "⭐ مسؤول", "Responsible": "المسؤول",
    "Task report": "تقرير المهمة", "Task report with photos": "تقرير المهمة مع الصور", "Share PDF on WhatsApp": "مشاركة PDF على واتساب", "WhatsApp message": "رسالة واتساب", "Not now": "ليس الآن", "Well done ✓": "أحسنت ✓", "Mark as done": "تحديد كمنجزة", "What was done (optional)": "ما الذي تم (اختياري)", "Photo proof (optional)": "إثبات بالصورة (اختياري)",
    "Please add a photo as proof.": "يرجى إضافة صورة كإثبات.", "Well done ✓": "أحسنت ✓", "Task cancelled": "تم إلغاء المهمة", "Task reopened": "أُعيد فتح المهمة", "Task saved": "تم حفظ المهمة",
    "Delete this task?": "حذف هذه المهمة؟", "task for you today": "مهمة لك اليوم", "tasks for you today": "مهام لك اليوم", "task overdue": "مهمة متأخرة", "tasks overdue": "مهام متأخرة", "task you gave overdue": "مهمة كلّفت بها متأخرة", "tasks you gave overdue": "مهام كلّفت بها متأخرة", "Mine (given by me / for me)": "مهامي (مني / لي)", "Everyone": "الجميع",
    "Chosen people": "أشخاص محددون", "Today only": "اليوم فقط", "Please choose who gets it.": "يرجى اختيار من يستلمها.", "📷 A photo is needed when it is done.": "📷 الصورة مطلوبة عند الإنجاز.",
        "Leave": "الإجازات", "+ Request leave": "+ طلب إجازة", "Request leave": "طلب إجازة", "Ask for leave, see your balance": "اطلب إجازة واعرف رصيدك",
    "Requests, who is away, balances": "الطلبات، من في إجازة، الأرصدة", "Annual leave left": "رصيد الإجازة السنوية", "Annual used": "السنوية المستخدمة", "Sick leave": "الإجازة المرضية",
    "Unpaid / other": "بدون راتب / أخرى", "My requests": "طلباتي", "No leave requests yet": "لا توجد طلبات إجازة بعد", "To approve": "للموافقة", "On leave": "في إجازة",
    "🌴 Give leave or vacation to staff": "🌴 إعطاء إجازة لموظف", "🌴 Give leave to a staff member": "🌴 إعطاء إجازة لموظف", "Annual leave (vacation)": "إجازة سنوية",
    "Fixed warehouse": "المستودع الثابت", "Approve and sign": "الموافقة والتوقيع", "Please sign first.": "يرجى التوقيع أولاً.", "Not fixed": "غير ثابت", "You see the answer in the bell.": "سترى الرد في الإشعارات.", "Ask for leave here. You see the answer in the bell.": "اطلب الإجازة هنا. سترى الرد في الإشعارات.", "🏢 Staff warehouses and who signs": "🏢 مستودعات الموظفين ومن يوقّع",
    "➕ Extend leave": "➕ تمديد الإجازة", "➕ Ask to extend my leave": "➕ طلب تمديد إجازتي", "New last day": "آخر يوم جديد", "This is the kind for the extra days only.": "هذا النوع للأيام الإضافية فقط.", "➕ Extension": "➕ تمديد", "Extend": "تمديد",
    "Travelling to (optional)": "السفر إلى (اختياري)", "Phone there (optional)": "رقم الهاتف هناك (اختياري)", "Travelling to": "السفر إلى", "Phone there": "الهاتف هناك", "Extended until": "مُددت حتى", "Back to work": "العودة إلى العمل", "This leave and its extensions": "هذه الإجازة وتمديداتها",
    "Balances": "الأرصدة", "All requests": "كل الطلبات", "No requests waiting": "لا توجد طلبات بانتظارك", "On leave today": "في إجازة اليوم", "Nobody is on leave today": "لا أحد في إجازة اليوم",
    "Next 30 days": "الـ 30 يوماً القادمة", "No leave planned": "لا توجد إجازات مخططة", "Per year": "في السنة", "Used": "المستخدم", "Left": "المتبقي", "Sick": "مرضية",
    "Unpaid": "بدون راتب", "Set": "تحديد", "Type of leave": "نوع الإجازة", "Annual": "سنوية", "Emergency": "طارئة", "Hajj": "حج", "Maternity": "أمومة",
    "From (first day off)": "من (أول يوم إجازة)", "To (last day off)": "إلى (آخر يوم إجازة)", "Reason / details": "السبب / التفاصيل", "Document (optional)": "مستند (اختياري)",
    "Medical certificate": "الشهادة الطبية", "Choose photo / PDF": "اختر صورة / PDF", "No medical certificate yet": "لا توجد شهادة طبية بعد", "Medical certificate (required)": "الشهادة الطبية (مطلوبة)", "For sick leave, add a photo or PDF of the medical certificate.": "للإجازة المرضية، أضف صورة أو ملف PDF للشهادة الطبية.",
    "Send request": "إرسال الطلب", "Leave request sent": "تم إرسال طلب الإجازة", "From": "من", "To": "إلى", "Working days": "أيام العمل", "Calendar days": "الأيام التقويمية",
    "Asked on": "تاريخ الطلب", "Approved by": "وافق عليها", "Rejected by": "رفضها", "Documents": "المستندات", "Reject": "رفض", "Cancel request": "إلغاء الطلب",
    "Cancel approved leave": "إلغاء الإجازة المعتمدة", "Leave PDF": "الإجازة PDF", "Delete request": "حذف الطلب", "Leave approved": "تمت الموافقة على الإجازة",
    "Leave rejected": "تم رفض الإجازة", "Days per year": "أيام في السنة", "leave request to approve": "طلب إجازة للموافقة", "leave requests to approve": "طلبات إجازة للموافقة",
    "Ask for leave here. Your supervisor or manager approves it, and you see the answer in the bell.": "اطلب الإجازة هنا. يوافق عليها المشرف أو المدير، وترى الرد في الإشعارات.",
    "This is your own request, so someone else must approve it.": "هذا طلبك، لذلك يجب أن يوافق عليه شخص آخر.",
        "Documents": "المستندات", "+ Add document": "+ إضافة مستند", "Add document": "إضافة مستند", "Edit document": "تعديل المستند", "Staff and company expiry dates": "تواريخ انتهاء الموظفين والشركة",
    "Civil ID, residency, passport, licence": "البطاقة المدنية، الإقامة، الجواز، الرخصة", "Civil ID": "البطاقة المدنية", "Residency (iqama)": "الإقامة", "Passport": "جواز السفر",
    "Driving licence": "رخصة القيادة", "Health card": "البطاقة الصحية", "Visa / work permit": "التأشيرة / إذن العمل", "Trade licence": "الرخصة التجارية",
    "Civil defence certificate": "شهادة الدفاع المدني", "Municipality licence": "ترخيص البلدية", "Warehouse lease": "عقد إيجار المستودع", "Insurance policy": "وثيقة التأمين",
    "Chamber of commerce": "غرفة التجارة", "Document": "المستند", "Number (optional)": "الرقم (اختياري)", "Issued (optional)": "تاريخ الإصدار (اختياري)", "Expires": "ينتهي",
    "Photos (front and back)": "الصور (الوجه والظهر)", "Number": "الرقم", "Issued": "تاريخ الإصدار", "Last updated by": "آخر تحديث بواسطة", "Delete document": "حذف المستند",
    "Document saved": "تم حفظ المستند", "Expired": "منتهي", "Expire in 30 days": "تنتهي خلال 30 يوماً", "Expire in 60 days": "تنتهي خلال 60 يوماً", "Expiring": "قريبة الانتهاء",
    "By staff": "حسب الموظف", "Company": "الشركة", "+ Company document": "+ مستند للشركة", "No company documents yet": "لا توجد مستندات للشركة بعد",
    "Share expiry report": "مشاركة تقرير الانتهاء", "Expiry report PDF": "تقرير الانتهاء PDF", "No documents yet": "لا توجد مستندات بعد", "Expires today": "ينتهي اليوم",
    "Please enter the expiry date.": "يرجى إدخال تاريخ الانتهاء.", "Delete this document?": "حذف هذا المستند؟", "No expiry date": "بدون تاريخ انتهاء",
    "Your documents and their expiry dates. Only you and the managers can see them.": "مستنداتك وتواريخ انتهائها. لا يراها إلا أنت والمدراء.",
        "I understand": "فهمت", "Not now": "ليس الآن", "Delete my account": "حذف حسابي", "Delete your account?": "حذف حسابك؟", "Keep my account": "إبقاء حسابي",
    "Ask to delete": "طلب الحذف", "Request sent to the admin": "تم إرسال الطلب إلى المسؤول", "Cancel the request": "إلغاء الطلب", "Request cancelled": "تم إلغاء الطلب",
    "Privacy policy": "سياسة الخصوصية", "Asked to delete account": "طلب حذف الحساب", "Delete account": "حذف الحساب", "Account deleted": "تم حذف الحساب",
        "More": "المزيد", "👔 Management – monitors only": "👔 الإدارة – متابعة فقط", "👔 Management": "👔 الإدارة", "My fuel bills": "فواتير الوقود الخاصة بي", "Your own fuel bills and claims": "فواتير الوقود والمطالبات الخاصة بك", "My time & fuel": "وقتي ووقودي", "Your own attendance, bills and claims": "حضورك وفواتيرك ومطالباتك",
    "Warehouses, shifts, overtime, holidays": "المستودعات، الورديات، العمل الإضافي، العطل", "Your details, signature, language": "بياناتك، توقيعك، اللغة",
    "Vehicles": "المركبات", "My vehicle": "مركبتي", "Expenses": "المصاريف", "Service, registration, insurance, repairs": "الصيانة، التسجيل، التأمين، الإصلاحات",
    "+ Add expense": "+ إضافة مصروف", "Add expense": "إضافة مصروف", "Who paid, or who will pay?": "من دفع أو من سيدفع؟", "I paid from my own money": "دفعت من مالي الخاص",
    "You get it back after approval: taxi, meals, parking, small purchases": "تسترده بعد الموافقة: تاكسي، وجبات، مواقف، مشتريات صغيرة", "Paid from petty cash": "دُفع من العهدة النقدية", "The warehouse cash you hold": "نقد المستودع الذي بحوزتك",
    "The company pays": "الشركة تدفع", "Company expenses": "مصاريف الشركة", "Staff expenses": "مصاريف الموظفين", "Your own expenses and petty cash": "مصاريفك والعهدة النقدية", "Add, approve and pay every cost": "إضافة كل المصاريف والموافقة عليها ودفعها",
    "Every cost in one place. Tap “+ Add expense” and choose who paid; the app opens the right form.": "كل المصاريف في مكان واحد. اضغط «+ إضافة مصروف» واختر من دفع، ويفتح التطبيق النموذج الصحيح.",
    "Staff expenses to approve and pay": "مصاريف الموظفين للموافقة والدفع", "Paid for something? Claim it back": "دفعت شيئاً؟ استرد المبلغ",
    "+ Add vehicle": "+ إضافة مركبة", "Add vehicle": "إضافة مركبة", "Edit vehicle": "تعديل المركبة", "Need attention": "تحتاج انتباه",
    "Maintenance this month": "الصيانة هذا الشهر", "office records": "سجلات المكتب", "Not assigned": "غير مخصصة", "Driver": "السائق",
    "Odometer": "عداد المسافة", "Last service": "آخر صيانة", "Next service": "الصيانة القادمة", "Registration until": "التسجيل حتى", "Insurance until": "التأمين حتى",
    "Not recorded": "غير مسجل", "+ Service / repair record": "+ سجل صيانة / إصلاح", "+ Expense": "+ مصروف", "I paid for something": "دفعت شيئاً",
    "History PDF": "السجل PDF", "Service and repair history": "سجل الصيانة والإصلاح", "Nothing recorded yet": "لا يوجد شيء مسجل بعد",
    "Plate number": "رقم اللوحة", "Make / model": "الشركة / الموديل", "Type": "النوع", "Year (optional)": "السنة (اختياري)", "Driver / user": "السائق / المستخدم",
    "Odometer now (km)": "العداد الآن (كم)", "Odometer date": "تاريخ العداد", "Service reminder": "تذكير الصيانة", "Service every (km)": "صيانة كل (كم)",
    "or every (months)": "أو كل (أشهر)", "Last service at (km)": "آخر صيانة عند (كم)", "First service at (km, new vehicle)": "أول صيانة عند (كم، مركبة جديدة)", "Last service date": "تاريخ آخر صيانة", "Documents": "المستندات",
    "Registration (istimara) until": "التسجيل (الاستمارة) حتى", "In use": "قيد الاستخدام", "New service / repair": "صيانة / إصلاح جديد",
    "Service / repair record": "سجل صيانة / إصلاح", "What was done": "ما الذي تم", "Odometer (km)": "العداد (كم)", "Cost (KD)": "التكلفة (د.ك)",
    "Workshop / garage": "الورشة / الكراج", "Details": "التفاصيل", "Receipt / bill photos": "صور الإيصال / الفاتورة", "Delete record": "حذف السجل",
    "Service / oil change": "صيانة / تغيير زيت", "Tyres": "إطارات", "Battery": "بطارية", "Brakes": "فرامل", "AC": "مكيف", "Repair": "إصلاح", "Accident": "حادث",
    "Registration / insurance": "تسجيل / تأمين", "Vehicle service / oil change": "صيانة المركبة / تغيير الزيت", "🔧 I paid for a service": "🔧 دفعت ثمن الصيانة", "Who paid?": "من دفع؟", "The company paid": "الشركة دفعت", "Odometer (km – needed for a service)": "العداد (كم – مطلوب للصيانة)", "The office recorded that you paid this. Check it, add a photo of the receipt and send.": "سجّل المكتب أنك دفعت هذا المبلغ. راجعه وأضف صورة الإيصال ثم أرسله.", "Vehicle emergency repair": "إصلاح طارئ للمركبة", "Tyre puncture / tyre": "بنشر / إطار", "Vehicle wash": "غسيل المركبة",
    "Tolls / parking": "رسوم / مواقف", "Small purchase": "مشتريات صغيرة", "+ New expense": "+ مصروف جديد", "New expense": "مصروف جديد", "Edit expense": "تعديل المصروف",
    "Money you paid yourself for work: pantry (tea, coffee, sugar), meals, taxi, emergency repairs, punctures, parking, small purchases. Add the receipt photo and you are paid back after approval.":
      "مبالغ دفعتها بنفسك للعمل: إصلاحات طارئة، بنشر، مواقف، مشتريات صغيرة. أضف صورة الإيصال وستُعاد إليك بعد الموافقة.",
    "To do": "للإنجاز", "Mine": "الخاصة بي", "Claimed": "المطالب به", "To pay": "للدفع", "approved, all months": "معتمد، كل الأشهر", "Paid this month": "المدفوع هذا الشهر",
    "No expenses yet": "لا توجد مصاريف بعد", "No expenses": "لا توجد مصاريف", "What for": "لأجل", "Vehicle (if for a vehicle)": "المركبة (إن كانت لمركبة)", "No vehicle": "بدون مركبة",
    "Odometer (km, optional)": "العداد (كم، اختياري)", "Amount paid (KD)": "المبلغ المدفوع (د.ك)", "Where (shop / garage)": "أين (المحل / الكراج)",
    "What happened / what was bought": "ماذا حدث / ماذا تم شراؤه", "Send for approval": "إرسال للموافقة", "Save and send again": "حفظ وإرسال مجدداً",
    "Paid by": "دفعه", "Where": "أين", "Verified by": "تحقق منه", "Approved by": "وافق عليه", "Receipts": "الإيصالات", "Share PDF": "مشاركة PDF",
    "Fix and send again": "تصحيح وإرسال مجدداً", "Your decision": "قرارك", "Check the receipt photos match the amount and date before deciding.": "تحقق من تطابق صور الإيصالات مع المبلغ والتاريخ قبل القرار.",
    "Approve": "موافقة", "Return": "إعادة", "Mark as paid": "تحديد كمدفوع", "Delete expense": "حذف المصروف", "Waiting": "بالانتظار", "Verified": "تم التحقق",
    "Approved, to pay": "تمت الموافقة، للدفع", "Paid": "مدفوع", "Returned": "مُعاد", "Rejected": "مرفوض", "Sent for approval": "أُرسل للموافقة", "Vehicle saved": "تم حفظ المركبة",
    "Record saved": "تم حفظ السجل", "No vehicle is assigned to you": "لا توجد مركبة مخصصة لك", "Amount paid (KD)": "المبلغ المدفوع (د.ك)", "Payment reference (optional)": "مرجع الدفع (اختياري)",
    "This is your own expense, so someone else must approve it.": "هذا مصروفك، لذلك يجب أن يوافق عليه شخص آخر.",
        "Photos of the goods": "صور البضائع", "Photos": "الصور", "Choose photos": "اختر صوراً", "No photos yet": "لا توجد صور بعد",
    "Photo": "صورة", "New photo": "صورة جديدة", "Remove photo": "إزالة الصورة", "Photo not found": "الصورة غير موجودة",
    "Up to 12 photos per note": "حتى 12 صورة لكل سند",
    "Pallets, labels, seals, damages… Up to 12 photos. They go on the PDF too.": "الطبليات، الملصقات، الأختام، الأضرار… حتى 12 صورة. تظهر في ملف PDF أيضاً.",
        "The note is removed for everyone. Its number is not used again.": "يُحذف السند للجميع. ولا يُستخدم رقمه مرة أخرى.", "pcs": "قطعة", "IN": "دخول", "OUT": "خروج", "▼ IN": "▼ دخول", "▲ OUT": "▲ خروج", "Open in Google Maps": "فتح في خرائط Google", "Google Maps": "خرائط Google",
    "Google Maps key": "مفتاح خرائط Google", "Want Google Maps? Add your Google Maps key in": "تريد خرائط Google؟ أضف مفتاح خرائط Google في",
    "Google refused the Maps key. Check it in Company settings. Showing the free map.": "رفضت Google مفتاح الخرائط. تحقق منه في إعدادات الشركة. يتم عرض الخريطة المجانية.",
    "Paste the key from Google Cloud (Keys & Credentials). With a key, the Live map uses Google Maps and shows place names. Without one, it uses the free map.":
      "الصق المفتاح من Google Cloud (المفاتيح وبيانات الاعتماد). مع المفتاح تستخدم الخريطة المباشرة خرائط Google وتعرض أسماء الأماكن. بدونه تُستخدم الخريطة المجانية.", "person": "شخص", "people without a salary. Tap": "أشخاص بدون راتب. اضغط",
    "Reload": "إعادة التحميل",
    "Check for updates": "البحث عن تحديثات",
    "Checking for updates…": "جارٍ البحث عن تحديثات…",
    "You have the latest version": "لديك أحدث إصدار",
    "Couldn't check for updates: no connection?": "تعذر البحث عن تحديثات: لا يوجد اتصال؟",
    "Inquiries & jobs": "الاستفسارات والأعمال", "Inquiries": "الاستفسارات", "Warehouse customer:": "عميل المستودع:",
    "Inquiries &amp; jobs": "الاستفسارات والأعمال",
    "Customer inquiries, proposals, follow-ups and confirmed job orders.": "استفسارات العملاء والعروض والمتابعات وأوامر العمل المؤكدة.",
    "Customer inquiries, proposals, follow-ups, job orders": "استفسارات العملاء، العروض، المتابعات، أوامر العمل",
    "+ New inquiry": "+ استفسار جديد",
    "New inquiry": "استفسار جديد",
    "Open inquiries": "استفسارات مفتوحة",
    "Proposals sent": "العروض المرسلة",
    "Jobs won": "أعمال مكتسبة",
    "Won per month": "المكتسب شهرياً",
    "follow-ups up to date": "المتابعات محدّثة",
    "Search company, phone, INQ / JO number": "ابحث بالشركة أو الهاتف أو رقم الاستفسار / أمر العمل",
    "Follow-ups": "المتابعات",
    "Lost": "خسرت",
    "All": "الكل",
    "Invoices": "الفواتير",
    "⚙ Proposal settings": "⚙ إعدادات العروض",
    "Due today or overdue": "مستحقة اليوم أو متأخرة",
    "Coming up": "القادمة",
    "Nothing to follow up today": "لا توجد متابعات اليوم",
    "No open inquiries": "لا توجد استفسارات مفتوحة",
    "No jobs yet": "لا توجد أعمال بعد",
    "Nothing here": "لا يوجد شيء هنا",
    "Customer": "العميل",
    "Company / customer name": "اسم الشركة / العميل",
    "Contact person": "الشخص المسؤول",
    "Phone / WhatsApp": "الهاتف / واتساب",
    "Email": "البريد الإلكتروني",
    "Area / address": "المنطقة / العنوان",
    "How they found us": "كيف عرفوا عنا",
    "Inquiry date": "تاريخ الاستفسار",
    "CR No. (optional)": "رقم السجل التجاري (اختياري)",
    "What they want to store": "ما يريدون تخزينه",
    "Storage type": "نوع التخزين",
    "General goods": "بضائع عامة",
    "Food – dry": "مواد غذائية – جافة",
    "Frozen food (−20 °C)": "أغذية مجمدة (−20 °م)",
    "Containers (open yard)": "حاويات (الساحة المفتوحة)",
    "Ambient, dry": "حرارة عادية، جاف",
    "Ambient, dry (Ardiya only)": "حرارة عادية، جاف (العارضية فقط)",
    "Frozen −20 °C (Ardiya only)": "مجمد −20 °م (العارضية فقط)",
    "Open yard (containers only)": "الساحة المفتوحة (حاويات فقط)",
    "Warehouse": "المستودع",
    "Expected start": "البدء المتوقع",
    "Expected period (months)": "المدة المتوقعة (أشهر)",
    "Commodity (on the proposal)": "نوع البضاعة (في العرض)",
    "Details / special requirements": "التفاصيل / المتطلبات الخاصة",
    "Volume and storage rates (per month)": "الحجم وأسعار التخزين (شهرياً)",
    "Quantity": "الكمية",
    "Volume unit": "وحدة الحجم",
    "Rate KD / unit / month": "السعر د.ك / وحدة / شهر",
    "KD / month": "د.ك / شهر",
    "+ Add line": "+ إضافة سطر",
    "Pallet": "طبلية",
    "Lump sum": "مبلغ مقطوع",
    "Container 20 ft": "حاوية 20 قدم",
    "Container 40 ft": "حاوية 40 قدم",
    "Container 40 ft HC": "حاوية 40 قدم عالية",
    "Container 45 ft HC": "حاوية 45 قدم عالية",
    "Leave the rate empty if you don't know it yet; you can add it before sending the proposal.": "اترك السعر فارغاً إن لم تعرفه بعد؛ يمكنك إضافته قبل إرسال العرض.",
    "Proposal": "العرض",
    "Reference / job order no.": "المرجع / رقم أمر العمل",
    "Next follow-up": "المتابعة التالية",
    "Extra notes on the proposal (one per line, optional)": "ملاحظات إضافية في العرض (سطر لكل ملاحظة، اختياري)",
    "The standard notes and required documents (Proposal settings) are added too.": "تُضاف أيضاً الملاحظات والمستندات المطلوبة الثابتة (إعدادات العروض).",
    "Save": "حفظ",
    "Cancel": "إلغاء",
    "Edit": "تعديل",
    "Requirement": "المتطلبات",
    "Contact": "المسؤول",
    "Phone": "الهاتف",
    "Area": "المنطقة",
    "Call": "اتصال",
    "WhatsApp chat": "محادثة واتساب",
    "Storage": "التخزين",
    "Period": "المدة",
    "Goods": "البضائع",
    "Qty": "الكمية",
    "Unit": "الوحدة",
    "Rate KD": "السعر د.ك",
    "Total per month": "الإجمالي شهرياً",
    "Send proposal": "إرسال العرض",
    "Proposal PDF": "العرض PDF",
    "Some rates are missing: edit the inquiry to add them before sending.": "بعض الأسعار ناقصة: عدّل الاستفسار لإضافتها قبل الإرسال.",
    "Next step": "الخطوة التالية",
    "+ Add follow-up": "+ إضافة متابعة",
    "✓ Customer confirmed – create job": "✓ العميل وافق – إنشاء أمر عمل",
    "Open again": "فتح مرة أخرى",
    "No follow-ups yet": "لا توجد متابعات بعد",
    "History": "السجل",
    "Delete inquiry": "حذف الاستفسار",
    "New": "جديد",
    "Proposal sent": "تم إرسال العرض",
    "Following up": "قيد المتابعة",
    "Job confirmed": "تم تأكيد العمل",
    "Job order": "أمر العمل",
    "Confirmed": "مؤكد",
    "Receiving goods": "استلام البضائع",
    "In storage": "في التخزين",
    "Completed": "مكتمل",
    "Cancelled": "ملغى",
    "Cancel job": "إلغاء العمل",
    "Change": "تغيير",
    "Link": "ربط",
    "Start": "البدء",
    "By": "بواسطة",
    "Create job order": "إنشاء أمر عمل",
    "Job order no.": "رقم أمر العمل",
    "Start date": "تاريخ البدء",
    "Note (optional)": "ملاحظة (اختياري)",
    "Warehouse customer (for IN / OUT notes)": "عميل المستودع (لسندات الدخول / الخروج)",
    "Change job order number": "تغيير رقم أمر العمل",
    "Agreed different rates? Edit the inquiry first so the job shows the final price.": "اتفقتم على أسعار مختلفة؟ عدّل الاستفسار أولاً ليظهر السعر النهائي.",
    "Follow-up": "متابعة",
    "How": "الطريقة",
    "What did they say?": "ماذا قالوا؟",
    "Tomorrow": "غداً",
    "3 days": "3 أيام",
    "1 week": "أسبوع",
    "2 weeks": "أسبوعان",
    "Save follow-up": "حفظ المتابعة",
    "Follow-up saved": "تم حفظ المتابعة",
    "Why": "السبب",
    "Details (optional)": "التفاصيل (اختياري)",
    "Mark as lost": "تسجيل كخاسر",
    "Price too high": "السعر مرتفع",
    "Chose another warehouse": "اختار مستودعاً آخر",
    "No space / type we don't offer": "لا توجد مساحة / نوع لا نقدمه",
    "Customer postponed": "العميل أجّل",
    "No reply": "لا يوجد رد",
    "Other": "أخرى",
    "Visit / meeting": "زيارة / اجتماع",
    "Site visit": "زيارة موقع",
    "Phone call": "مكالمة هاتفية",
    "Walk-in": "زيارة مباشرة",
    "Website": "الموقع الإلكتروني",
    "Referral": "توصية",
    "Existing customer": "عميل حالي",
    "Goods IN / OUT": "دخول / خروج البضائع",
    "Job order (optional)": "أمر العمل (اختياري)",
    "No job order": "بدون أمر عمل",
    "Choose the customer first": "اختر العميل أولاً",
    "No open job order for this customer": "لا يوجد أمر عمل مفتوح لهذا العميل",
    "Excel (CSV)": "إكسل (CSV)",
    "+ Invoice": "+ فاتورة",
    "New invoice": "فاتورة جديدة",
    "Month": "الشهر",
    "Invoice date": "تاريخ الفاتورة",
    "Period from": "الفترة من",
    "Period to": "الفترة إلى",
    "Due date": "تاريخ الاستحقاق",
    "Charges": "الرسوم",
    "+ Add line (handling, offloading…)": "+ إضافة سطر (مناولة، تفريغ…)",
    "Notes on the invoice (optional)": "ملاحظات على الفاتورة (اختياري)",
    "Make invoice": "إنشاء الفاتورة",
    "Unpaid": "غير مدفوعة",
    "Paid": "مدفوعة",
    "Overdue": "متأخرة",
    "Received": "المستلم",
    "Who owes money": "من عليه مستحقات",
    "All invoices": "كل الفواتير",
    "Everything is paid": "كل شيء مدفوع",
    "Send invoice": "إرسال الفاتورة",
    "Invoice PDF": "الفاتورة PDF",
    "✓ Mark as paid": "✓ تسجيل كمدفوعة",
    "Cancel invoice": "إلغاء الفاتورة",
    "Set back to unpaid": "إرجاعها إلى غير مدفوعة",
    "Delete invoice": "حذف الفاتورة",
    "Amount received (KD)": "المبلغ المستلم (د.ك)",
    "Date received": "تاريخ الاستلام",
    "Payment reference (cheque no., transfer, cash…)": "مرجع الدفع (رقم الشيك، تحويل، نقداً…)",
    "Mark as paid": "تسجيل كمدفوعة",
    "Invoice not found": "الفاتورة غير موجودة",
    "Only unpaid invoices can be changed.": "يمكن تعديل الفواتير غير المدفوعة فقط.",
    "Total": "الإجمالي",
    "Description": "الوصف",
    "Proposal &amp; invoice settings": "إعدادات العروض والفواتير",
    "Proposal & invoice settings": "إعدادات العروض والفواتير",
    "Payment due after (days)": "الاستحقاق بعد (أيام)",
    "Next reference number": "رقم المرجع التالي",
    "Backup to Excel": "نسخة احتياطية إلى إكسل",
    "Download backup (Excel)": "تنزيل النسخة الاحتياطية (إكسل)",
    "Making the backup…": "جارٍ إنشاء النسخة الاحتياطية…",
    "No backup made on this device yet.": "لم تُنشأ نسخة احتياطية على هذا الجهاز بعد.",
    "No backup yet": "لا توجد نسخة احتياطية بعد",
    "Only the admin can make a backup": "المسؤول فقط يمكنه إنشاء نسخة احتياطية",
    "✓ Backup downloaded. Open it in Excel or Google Sheets.": "✓ تم تنزيل النسخة الاحتياطية. افتحها في إكسل أو Google Sheets.",
    "Make your first Excel backup of all data": "أنشئ أول نسخة احتياطية إكسل لكل البيانات",
    "Sales / inquiries": "المبيعات / الاستفسارات",
    "Sales / inquiries (included)": "المبيعات / الاستفسارات (مشمولة)",
    "Turn on pop-ups": "تشغيل الإشعارات المنبثقة",
    "Notifications": "الإشعارات"
  };

  // words replaced inside otherwise-translated text (dates, units)
  var WORDS = {
    January: "يناير", February: "فبراير", March: "مارس", April: "أبريل", May: "مايو", June: "يونيو", July: "يوليو",
    August: "أغسطس", September: "سبتمبر", October: "أكتوبر", November: "نوفمبر", December: "ديسمبر",
    Jan: "يناير", Feb: "فبراير", Mar: "مارس", Apr: "أبريل", Jun: "يونيو", Jul: "يوليو", Aug: "أغسطس", Sep: "سبتمبر",
    Oct: "أكتوبر", Nov: "نوفمبر", Dec: "ديسمبر",
    Monday: "الاثنين", Tuesday: "الثلاثاء", Wednesday: "الأربعاء", Thursday: "الخميس", Friday: "الجمعة", Saturday: "السبت", Sunday: "الأحد",
    Mon: "الاثنين", Tue: "الثلاثاء", Wed: "الأربعاء", Thu: "الخميس", Fri: "الجمعة", Sat: "السبت", Sun: "الأحد",
    km: "كم", KD: "د.ك", now: "الآن", ago: "مضت", min: "د", bills: "فواتير", bill: "فاتورة", points: "نقاط", point: "نقطة",
    about: "حوالي", people: "أشخاص", person: "شخص", claims: "مطالبات", claim: "مطالبة", hours: "ساعات", days: "أيام", day: "يوم"
  };

  var PATTERNS = [
    [/^(\d+) items? · ([\d.,]+(?: \+ [\d.,]+ pcs)?) Qty$/, "$1 صنف · الكمية $2"], [/^(\d+) items? · ([\d.,]+(?: \+ [\d.,]+ pcs)?) Qty · ([\d.,]+) CBM$/, "$1 صنف · الكمية $2 · $3 CBM"], [/^(\d+) items? · (\d+) warehouses?$/, "$1 صنف · $2 مستودع"], [/^(\d+) items?$/, "$1 صنف"], [/^(\d+) items? · ([\d.,]+) CBM$/, "$1 صنف · $2 CBM"], [/^📥 Goods to us ·$/, "📥 بضاعة إلينا ·"], [/^📤 Goods out ·$/, "📤 إخراج بضاعة ·"], [/^In since (.+)$/, "منذ $1"], [/^(.+) in open orders$/, "$1 في طلبات مفتوحة"],
    [/^⏰ Automatic sign out at (.+)$/, "⏰ انصراف تلقائي الساعة $1"],
    [/^Location access for (.+) is turned off\. Allow it \(Permissions → Location → Allow\) – it must stay on during working hours\.$/, "تم إيقاف وصول $1 إلى الموقع. اسمح به (الأذونات ← الموقع ← سماح) – يجب أن يبقى مُشغّلاً خلال ساعات العمل."],
    [/^⚠ Location OFF since (\d\d:\d\d) \(app access removed\)$/, "⚠ الموقع مُطفأ منذ $1 (تم إيقاف وصول التطبيق)"], [/^⚠ Location OFF since (\d\d:\d\d)$/, "⚠ الموقع مُطفأ منذ $1"],
    [/^⚠ Location OFF$/, "⚠ الموقع مُطفأ"],
    [/^location OFF(?: \/ no signal)?: (.+)$/, "الموقع مُطفأ: $1"], [/^no location 20\+ min: (.+)$/, "لا يوجد موقع منذ 20+ دقيقة: $1"],
    [/^⏰ Expiry reminders · (\d+)$/, "⏰ تذكيرات انتهاء الصلاحية · $1"], [/^⏰ Expiry · (\d+) \/ (\d+)$/, "⏰ انتهاء · $1 / $2"], [/^Expired · (\d+) \/ (\d+)$/, "منتهية · $1 / $2"], [/^(\d+) expired$/, "$1 منتهية"], [/^⏰ Expiry (\d+) \/ (\d+) · (\d+) expired$/, "⏰ انتهاء $1 / $2 · $3 منتهية"], [/^⏰ Expiry (\d+) \/ (\d+)$/, "⏰ انتهاء $1 / $2"], [/^Saved – valid until (.+)$/, "تم الحفظ – ساري حتى $1"], [/^The new date must be after (.+)\.$/, "يجب أن يكون التاريخ الجديد بعد $1."], [/^\+ (\d+) more →$/, "+ $1 أخرى ←"], [/^✓ Done · (.+)$/, "✓ تم · $1"], [/^Please enter the expiry date for (.+)\.$/, "يرجى إدخال تاريخ الانتهاء لـ $1."],
    [/^✅ (\d+) \/ (\d+) confirmed$/, "✅ $1 / $2 أكّدوا"],
    [/^New version of (.+) ready$/, "إصدار جديد من $1 جاهز"],
    [/^New version of (.+) ready – it opens by itself when you finish$/, "إصدار جديد من $1 جاهز – يفتح تلقائياً عند الانتهاء"],
    [/^App files: (.+)$/, "ملفات التطبيق: $1"],
    [/^notes with job (.+)$/, "سندات أمر العمل $1"],
    [/^storage value (.+)$/, "قيمة التخزين $1"],
    [/^(\d+) to follow up$/, "$1 للمتابعة"],
    [/^Follow-ups \((\d+)\)$/, "المتابعات ($1)"],
    [/^Open \((\d+)\)$/, "مفتوحة ($1)"],
    [/^Jobs \((\d+)\)$/, "الأعمال ($1)"],
    [/^Invoices \((\d+) overdue\)$/, "الفواتير ($1 متأخرة)"],
    [/^Last backup (\d+) days ago$/, "آخر نسخة احتياطية قبل $1 يوم"],
    [/^Last backup today$/, "آخر نسخة احتياطية اليوم"],
    [/^Proposal (.+)$/, "العرض $1"],
    [/^Total KD ([\d.,]+) \/ month$/, "الإجمالي $1 د.ك / شهر"],
    [/^hourly wage = salary ÷ (\d+) ÷ (\d+)$/, "أجر الساعة = الراتب ÷ $1 ÷ $2"],
    [/^OT ×([\d.]+), Friday ×([\d.]+), holiday ×([\d.]+)$/, "الإضافي ×$1، الجمعة ×$2، العطلة ×$3"],
    [/^(\d+) min ago$/, "قبل $1 دقيقة"],
    [/^(\d+(?:\.\d+)?) km from (.+)$/, "$1 كم من $2"],
    [/^(\d+) m from (.+)$/, "$1 م من $2"],
    [/^At (.+)$/, "في $1"],
    [/^Saved as (.+)$/, "تم الحفظ باسم $1"], [/^Expires in (\d+) days?$/, "ينتهي خلال $1 يوم"], [/^Expired (\d+) days? ago$/, "انتهى منذ $1 يوم"], [/^Valid until (.+)$/, "ساري حتى $1"], [/^(Annual|Sick|Emergency|Unpaid|Hajj|Maternity|Other) leave$/, "إجازة $1"], [/^On leave today: (.+)$/, "🌴 في إجازة اليوم: $1"], [/^New task for you: (.+)$/, "مهمة جديدة لك: $1"], [/^Task done by (.+?): (.+)$/, "أنجز $1 المهمة: $2"], [/^Task given to (.+)$/, "تم تكليف $1 بالمهمة"],
    [/^(\d+) chosen$/, "تم اختيار $1"], [/^To: (.+)$/, "إلى: $1"], [/^(\d+) min ago$/, "قبل $1 دقيقة"], [/^(\d+) h ago$/, "قبل $1 ساعة"], [/^Service due in (.+) km$/, "الصيانة مستحقة بعد $1 كم"], [/^Service overdue by (.+) km$/, "الصيانة متأخرة بـ $1 كم"],
    [/^(Registration|Insurance) expires in (\d+) days?$/, "ينتهي $1 خلال $2 يوم"], [/^(Registration|Insurance) expired on (.+)$/, "انتهى $1 في $2"],
    [/^Returned: (.+)$/, "أُعيد: $1"], [/^Rejected: (.+)$/, "رُفض: $1"], [/^(.+) \(customer side\)$/, "$1 (طرف العميل)"], [/^(.+) \(EZ Storage staff\)$/, "$1 (موظف EZ Storage)"], [/^⚠ Damaged: (\d+) pcs$/, "⚠ تالف: $1 قطعة"], [/^(\d+) of (\d+) damaged$/, "$1 من $2 تالفة"], [/^Line (\d+): (.+)$/, "السطر $1: $2"],
    [/^Up to 6 damage photos per line$/, "حتى 6 صور ضرر لكل سطر"], [/^(\d+) of 12 photos$/, "$1 من 12 صورة"], [/^Uploading photo (\d+) of (\d+)…$/, "جارٍ رفع الصورة $1 من $2…"], [/^Edit (IN|OUT)-(.+)$/, "تعديل $1-$2"], [/^Delete (.+)\?$/, "حذف $1؟"],
    [/^Please add: (.+)\.$/, "يرجى إضافة: $1."], [/^(\d+) notes \(3 months\)$/, "$1 سندات (3 أشهر)"],
    [/^There is already a customer called (.+)\.$/, "يوجد عميل باسم $1."]
  ];
  var KEYS = Object.keys(AR).sort(function (a, b) { return b.length - a.length; });
  var WORD_RE = new RegExp("\\b(" + Object.keys(WORDS).join("|") + ")\\b", "g");
  var lang = "en";
  try { lang = localStorage.getItem("ezstaff-lang") || "en"; } catch (e) {}

  function units(s) {
    return s.replace(/\b(\d+)h (\d+)m\b/g, "$1س $2د").replace(/\b(\d+)h\b/g, "$1س").replace(/\b(\d+)m\b/g, "$1د")
      .replace(WORD_RE, function (w) { return WORDS[w]; });
  }
  /** Text that is data (names, numbers, emails, codes), not an English sentence: kept as it is. */
  function isData(t) {
    return !t.split(/\s+/).some(function (w) { return /^[a-z]{3,}[.,:;!?]*$/.test(w) && w.indexOf("@") < 0; });
  }

  /** Arabic for the text, or null when it can't be fully translated (then the English stays, never half and half). */
  function full(t) {
    t = t.trim();
    if (!t) return t;
    if (AR[t] !== undefined) return AR[t];
    if (!/[A-Za-z]/.test(t)) return t;
    if (t.indexOf(" · ") > 0) {
      var parts = t.split(" · ").map(function (p) { var f = full(p); return f === null ? (isData(p) ? p : null) : f; });
      return parts.indexOf(null) >= 0 ? null : parts.join(" · ");
    }
    for (var j = 0; j < PATTERNS.length; j++) {
      var mm = t.match(PATTERNS[j][0]);
      if (mm) return PATTERNS[j][1].replace(/\$(\d)/g, function (_, n) { var g = mm[n] || "", f = full(g); return f === null ? g : f; });
    }
    for (var i = 0; i < KEYS.length; i++) {
      var k = KEYS[i];
      if (k.length < 2 || t.length <= k.length) continue;
      var rest;
      if (t.indexOf(k) === 0 && /[\s(:,.]/.test(t.charAt(k.length) + k.charAt(k.length - 1))) {
        rest = t.slice(k.length);
        var fr = full(rest);
        if (fr === null && isData(rest)) fr = units(rest.trim());
        if (fr !== null) return AR[k] + (/^[,.:)]/.test(rest) ? "" : " ") + fr;
      }
      if (t.slice(-k.length) === k && /[\s()]/.test(t.charAt(t.length - k.length - 1) + k.charAt(0))) {
        rest = t.slice(0, t.length - k.length);
        var fl = full(rest);
        if (fl === null && isData(rest)) fl = units(rest.trim());
        if (fl !== null) return fl + " " + AR[k];
      }
    }
    var u = units(t);
    return isData(u) ? u : null;
  }

  // the dictionary says "EZ Staff" / "EZ Storage"; other companies' builds swap in their own names
  var C0 = window.EZ_CONFIG || {}, APPN = C0.appName || "EZ Staff", CON = C0.companyName || "EZ Storage";
  function tr(text) {
    if (!/[A-Za-z]/.test(text)) return text;
    var out;
    if (APPN !== "EZ Staff" || CON !== "EZ Storage") {
      var norm = text.split(APPN).join("EZ Staff").split(CON).join("EZ Storage");
      out = full(norm);
      if (out !== null) out = out.split("EZ Staff").join(APPN).split("EZ Storage").join(CON);
    } else out = full(text);
    if (out === null) return text;
    return text.match(/^\s*/)[0] + out + text.match(/\s*$/)[0];
  }

  var SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1, CANVAS: 1, svg: 1, SVG: 1 };
  function walk(node) {
    if (lang !== "ar" || !node) return;
    if (node.nodeType === 3) {
      if (node.__ar === node.nodeValue) return;
      var v = tr(node.nodeValue);
      if (v !== node.nodeValue) node.nodeValue = v;
      node.__ar = node.nodeValue;
      return;
    }
    if (node.nodeType !== 1 || SKIP[node.nodeName] || node.hasAttribute("data-notr") || (node.classList && node.classList.contains("leaflet-pane"))) return;
    ["placeholder", "aria-label", "title"].forEach(function (a) {
      var v = node.getAttribute(a);
      if (v && /[A-Za-z]/.test(v)) node.setAttribute(a, tr(v));
    });
    for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
  }

  function apply() {
    var root = document.documentElement;
    root.lang = lang === "ar" ? "ar" : "en";
    root.dir = lang === "ar" ? "rtl" : "ltr";
    if (document.body) walk(document.body);
  }

  var obs = new MutationObserver(function (list) {
    if (lang !== "ar") return;
    list.forEach(function (m) {
      if (m.type === "childList") for (var i = 0; i < m.addedNodes.length; i++) walk(m.addedNodes[i]);
      else if (m.type === "characterData") walk(m.target);
    });
  });
  function startObs() { obs.observe(document.body, { childList: true, subtree: true, characterData: true }); apply(); }
  if (document.body) startObs(); else document.addEventListener("DOMContentLoaded", startObs);

  window.EZ_I18N = {
    get lang() { return lang; },
    /** "en" or "ar"; English needs a redraw (the app re-renders the screen afterwards). */
    set: function (l) {
      l = l === "ar" ? "ar" : "en";
      try { localStorage.setItem("ezstaff-lang", l); } catch (e) {}
      if (l === lang) return false;
      lang = l;
      apply();
      return true;
    },
    tr: function (s) { return lang === "ar" ? tr(s) : s; }
  };
})();

/* 8.9.111: full refresh of the app files on every phone */
