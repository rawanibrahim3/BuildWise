# BuildWise – تقرير الإصلاح (v5)

> كل البيانات **Synthetic** (بيانات توليدية للعرض التوضيحي) وليست بيانات سوق حقيقية. لم يُحذف أو يُعدَّل أي صف مصدر،
> ولم تُخترع أي قيمة. لم تتغير البنية ولا أي Agent ولا الـ Orchestrator / Dependencies / Parallel Execution / Retry، ولا تصميم الـ Dashboard.

## 1) المشاكل المكتشفة وما تم فيها

| # | المشكلة (الدليل) | الإصلاح | الاختبار الذي يثبته |
|---|---|---|---|
| S1 | **مفتاح Gemini حقيقي** داخل `.env` في الأرشيف (53 حرفًا) + بريد شخصي في `agent_template/.env.example` | حُذف `.env` من النسخة، البريد استُبدل بـ `you@example.com`، `.gitignore`/`.dockerignore` يمنعان أي `.env*` عدا الأمثلة | `test_no_secrets_or_personal_emails_in_the_package`, `test_env_example_keeps_secrets_empty` |
| S2 | `buildwise.db` (بيانات تشغيل/زيارات)، `__pycache__`، `live_refresh.log`، لقطات `data_production/live` داخل التسليم | حُذفت (تُعاد توليدها تلقائيًا) | `test_deliverable_has_no_env_db_cache_or_logs` |
| S3 | `limit` بلا سقف في `/workflows` و`/location/history` (يمكن سحب كل السجل) | `1 ≤ limit ≤ 200` | – (تحقق يدوي في الكود) |
| D1 | **سعر السوق** في Material يشمل عروضًا من موردين **خارج نطاق خدمتهم** (519 عرضًا للأسمنت في القاهرة مقابل 219 مؤهلاً) | قاعدة واحدة `bw_common.market_price` تعتمد العروض المؤهلة فقط (متاح + في المخزون + داخل النطاق) | `test_market_price_ignores_suppliers_that_cannot_serve_the_site` |
| D2 | Budget كان يستخدم **متوسطًا مختلفًا** عن Material (أسعار المشروع نفسه قد تختلف بين الـ Agents) | Budget يستدعي نفس `market_price` | `test_material_and_budget_use_the_same_market_price`, `test_standalone_budget_materials_cost_equals_material_agent` |
| D3 | **عروض مفقودة**: الطوب بلا أي عرض في الداتا ويُسعَّر 2 جنيه افتراضيًا **بصمت** | `missing_quotes` + `data_quality_warnings` + `placeholder_cost_egp` في Material، تمرير التحذير عبر Budget إلى Report (`warnings` + سطر عربي) | `test_missing_quotes_are_reported_not_silent`, `test_report_surfaces_data_quality_warnings_…` |
| D4 | "أرخص مورد" يظهر بسعر عرضه الخام (الأسمنت 9,650) وهو **أعلى** من متوسط السوق (8,726) لأن المقارنة بـ price-index لمواصفات مختلفة | إضافة `comparable_price_egp` (سعر السوق × المؤشر) وعرضه في التقرير بجانب سعر العرض | `test_best_offer_never_outside_service_radius_or_unavailable` |
| D5 | **تكرار**: 49 زوج (طلب، مورد) فيه أكثر من عرض (8 منها فيها أكثر من عرض *متاح*) → المورد ينافس نفسه | يُحتسب المورد مرة واحدة لكل طلب (أحدث `quote_id` بين المؤهَّل) – سبب `superseded_duplicate_quote` | `test_same_supplier_counts_once_per_requirement`, `test_duplicate_expired_quote_does_not_supersede_a_valid_one` |
| D6 | `best_offers_per_requirement.csv` و`supplier_performance.csv` كانا يرتّبان بالسعر الخام ويتجاهلان التكرار، وفجوات العروض (52,929 طلبًا) بلا تصنيف | أُعيد بناؤهما بنفس قاعدة الـ Agents + عمود `no_offer_reason` (انظر 2) | `test_offer_table_is_consistent_with_the_eligibility_rule`, `test_supplier_performance_denominators` |
| F1 | حالات حدية بلا تحقق: `coverage_ratio` > 1 أو 0 (بصمة أكبر من الأرض)، `floors = 0`، `sellable_ratio` > 1 أو 0 | رفض صريح برسالة خطأ في Property / Planning / Investment | `test_property_rejects_impossible_geometry`, `test_planning_rejects_zero_floors_…` |
| F2 | معادلات الربح/ROI/الميزانية/صافي الدخل | **سليمة** (تحقّقت بالأرقام، حالة التعادل ROI=0، والمتطابقة `NOI − other_expenses`) – لم تُعدَّل | `test_investment_financials_balance`, `test_budget_total_equals_its_parts`, `test_cashflow_net_income_identity` |
| X1 | Docker: `app` يبدأ قبل جاهزية الوكلاء (تحميل ~10–30 ث) | `healthcheck` للوكلاء الثمانية + `depends_on: service_healthy` | تشغيل `docker/start_agents.sh` وأمر الـ healthcheck فعليًا (8/8 خلال ~8 ث) |

## 2) تصنيف العروض المفقودة (من `best_offers_per_requirement.csv` بعد الإصلاح)
65,118 طلب مواد: **12,189** لها عرض مؤهل. الباقي **52,929** مصنف: `no_available_quote` 28,891 (كل العروض منتهية/معلقة) ·
`all_available_quotes_outside_service_radius` 24,028 · `all_available_quotes_out_of_stock` 5 · مزيج 5.
العروض المتاحة خارج نطاق خدمة المورد: 30,476 من 43,419 (لا يمكن اختيارها).

## 3) الملفات المعدّلة وأسبابها
`_shared/bw_common.py` (قاعدة الأهلية الموحدة، `market_price`, `prepare_quotes`) · `material_agent/main.py` · `budget_agent/main.py` ·
`report_agent/main.py` (تمرير التحذيرات والسعر المقارَن) · `property_agent/main.py`, `planning_agent/main.py`, `investment_agent/main.py` (تحقق المدخلات) ·
`tools/build_production_data.py` (نفس القاعدة + `--from-production` + `no_offer_reason`) · `data_production/best_offers_per_requirement.csv`, `supplier_performance.csv` (أُعيد توليدهما) ·
`app/main.py` (سقف `limit`) · `docker-compose.yml` · `.gitignore`, `.dockerignore`, `agent_template/.env.example` · `tests/test_v5_fixes.py` (جديد، 23 اختبارًا).
حُذفت من التسليم: `.env`, `buildwise.db`, `__pycache__`, `live_refresh.log`, `data_production/live/`.

## 4) نتائج الاختبارات
| | قبل | بعد |
|---|---|---|
| المجموعة الكاملة | 154 passed, 23 skipped | **177 passed**, 23 skipped, 0 failed |
| اختبارات v5 الجديدة على الكود **الأصلي** | **16 فشلت** / 7 نجحت (الـ 7 هي المعادلات المالية السليمة أصلًا) | 23/23 نجحت |

Workflow كامل (8 Agents، مثال `examples/full_pipeline.json`، القاهرة 600 م² × 5 أدوار):
| | قبل | بعد |
|---|---|---|
| حالة التشغيل | 7/7 + report ناجح | 7/7 + report ناجح |
| تكلفة المواد Material = Budget = Report | 14,674,228 (سعر أسمنت 8,726 يشمل موردين خارج النطاق) | **14,624,080** في الثلاثة (أسمنت 8,493، مؤهلون فقط) |
| الطوب (بلا عروض) | سعر 2 جنيه بدون أي تحذير | تحذير في Material/Budget/Report |
| الإجمالي/الإيراد/الربح/ROI في Report | 27,771,633 / 43,154,640 / 15,383,007 / 55.4% | 27,706,540 / 43,154,640 / 15,448,100 / 55.8% |
حالة حدية (أسوان، طابق واحد، ميزانية عميل، أرض + تمويل): اكتمل 7/7؛ كل الموردين المقترحين من أسوان، القرار `not recommended` (ROI −71.3%).

## 5) مشاكل لم تُحل (وسببها)
1. **Docker/Compose لم يُشغَّل فعليًا**: بيئة العمل لا تحتوي Docker. تحققت من صلاحية `docker-compose.yml`، وشغّلت `docker/start_agents.sh` وأمر الـ healthcheck مباشرة، وأنشأت بيئة نظيفة وثبّتّ `requirements.txt`. **يجب تشغيل `docker compose up --build` مرة على جهازكم** (مع `BUILDWISE_API_KEY` من 16+ حرفًا).
2. **تدوير المفتاح**: مفتاح Gemini كان في الأرشيف المُشارَك – احذفوه/أعيدوا إصداره من Google AI Studio؛ إزالته من الملفات لا تلغي تسرّبه.
3. **تعارض ميزانية المشروع مع تكلفة المتطلبات (Q6)** و Q3, Q4, Q5, Q9, Q10: جداول المصدر (الميزانيات، المتطلبات، المكتبة الأصلية `FINAL_PRO_AGENT`) **غير موجودة في الحزمة**، فلا يمكن التحقق منها أو إصلاحها دون اختلاق قيم. موثّقة في `DATA_QUALITY_REPORT.md`. الـ Agents لا تعتمد عليها (التكاليف تُحسب من المساحة × الكميات × أسعار العروض).
4. **23 اختبارًا skipped** تحتاج `BUILDWISE_LIBRARY_DIR` (المكتبة الأصلية غير موجودة).
5. مقياس الخدمة جغرافيًا **تقريبي** (مسافة عاصمة–عاصمة)؛ مورد قرب حدود محافظتين قد يُستبعد خطأً.
6. توقعات "أحدث `quote_id`" لحل التكرار افتراض موثّق (لا يوجد عمود تاريخ في العروض).
7. بيانات `Live` (سعر الصرف/التضخم/الطقس) أُزيلت من التسليم؛ تُعاد بـ `tools/refresh_live_data.py` وبدونها يعمل النظام بالقيم الافتراضية مع الإشارة لذلك (مثلاً "Financing not included").

## 6) جولة ثانية (تحسينات إضافية)
* `property_agent` صار يستورد جداول المحافظات و`normalize`/`plain`/`prev` من `bw_common` بدل نسخ مكررة (اختبار: `test_property_agent_uses_the_shared_governorate_tables`).
* Material يحذّر عند اقتراح مورد تقييمه أقل من 3.5 (تحذير فقط، لا استبعاد) – `test_material_flags_low_reliability_suppliers`.
* Report: لو تجاوزت الأسعار الافتراضية 10% من تكلفة المواد (قابلة للتعديل بـ `max_placeholder_share_pct`) يصبح القرار `incomplete data` مع تحذير، ويظهر `placeholder_share_pct` – `test_report_is_incomplete_when_placeholders_dominate_the_materials_cost`.
* النتيجة: 180 passed, 23 skipped؛ الـ Workflow الكامل 7/7 + report، ومثال القاهرة (الطوب 1.5% فقط) ما زال `review before proceeding`.
* `structure_budget_egp` أُضيف في Budget وReport كاسم أوضح لـ `total_budget_egp` (ميزانية الهيكل فقط)؛ الاسم القديم محفوظ فلا ينكسر الـ Dashboard أو أي عميل. التكلفة الشاملة تبقى `total_project_cost_egp`. اختبار: `test_structure_budget_alias_and_all_in_cost_are_distinct`.
