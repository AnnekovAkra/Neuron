document.addEventListener('DOMContentLoaded', async () => {
    let sqlDb = null;
    let isAdminLoggedIn = false;

    const DEFAULT_ADMIN_PASS = '1234';

    function escapeHTML(str) {
        const div = document.createElement('div');
        div.textContent = String(str || '');
        return div.innerHTML;
    }

    function showToast(msg) {
        const t = document.getElementById('toast');
        if (!t) return;
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(window.__toastTimer);
        window.__toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
    }

    async function sha256Hex(text) {
        if (window.crypto && window.crypto.subtle) {
            const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
            return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
        return 'plain_' + text;
    }

    // --- Автономная SQL-база данных (работает без интернета и без file:// блокировок) ---
    const DB_STORAGE_KEY = 'neuron_sql_database_v2';

    function createEmptyTables() {
        return {
            settings: [],
            leads: [],
            articles: [],
            useful: [],
            reviews: [],
            _seq: { leads: 0, articles: 0, useful: 0, reviews: 0 }
        };
    }

    function loadDatabaseFromStorage() {
        try {
            const raw = localStorage.getItem(DB_STORAGE_KEY);
            return raw ? JSON.parse(raw) : createEmptyTables();
        } catch (e) {
            return createEmptyTables();
        }
    }

    async function persistSqlDatabase() {
        if (!sqlDb) return;
        try {
            localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(sqlDb));
        } catch (e) {
            showToast('Внимание: слишком большой объём файлов для памяти браузера.');
        }
    }

    function sqlQueryAll(query, params = []) {
        if (!sqlDb) return [];
        const q = query.trim().toLowerCase();
        if (q.startsWith('select v from settings where k =')) {
            const row = sqlDb.settings.find(r => r.k === params[0]);
            return row ? [{ v: row.v }] : [];
        }
        if (q.startsWith('select k, v from settings')) {
            return [...sqlDb.settings];
        }
        if (q.includes('from leads')) return [...sqlDb.leads].reverse();
        if (q.includes('from articles')) return [...sqlDb.articles].reverse();
        if (q.includes('from useful')) return [...sqlDb.useful].reverse();
        if (q.includes('from reviews')) return [...sqlDb.reviews].reverse();
        return [];
    }

    function sqlExec(query, params = []) {
        if (!sqlDb) return;
        const q = query.trim().toLowerCase();

        if (q.includes('into settings')) {
            const idx = sqlDb.settings.findIndex(r => r.k === params[0]);
            if (idx >= 0) sqlDb.settings[idx].v = params[1];
            else sqlDb.settings.push({ k: params[0], v: params[1] });
        } else if (q.startsWith('insert into leads')) {
            sqlDb._seq.leads += 1;
            sqlDb.leads.push({ id: sqlDb._seq.leads, name: params[0], phone: params[1], note: params[2], source: params[3], created_at: params[4] });
        } else if (q.startsWith('delete from leads')) {
            sqlDb.leads = sqlDb.leads.filter(r => r.id !== params[0]);
        } else if (q.startsWith('insert into articles')) {
            sqlDb._seq.articles += 1;
            sqlDb.articles.push({ id: sqlDb._seq.articles, slug: params[0], title: params[1], pub_date: params[2], content: params[3], media_type: params[4], media_data: params[5] });
        } else if (q.startsWith('delete from articles')) {
            sqlDb.articles = sqlDb.articles.filter(r => r.id !== params[0]);
        } else if (q.startsWith('insert into useful')) {
            sqlDb._seq.useful += 1;
            sqlDb.useful.push({ id: sqlDb._seq.useful, slug: params[0], title: params[1], pub_date: params[2], description: params[3], preview_type: params[4], preview_data: params[5], files_json: params[6] });
        } else if (q.startsWith('delete from useful')) {
            sqlDb.useful = sqlDb.useful.filter(r => r.id !== params[0]);
        } else if (q.startsWith('insert into reviews')) {
            sqlDb._seq.reviews += 1;
            sqlDb.reviews.push({ id: sqlDb._seq.reviews, author: params[0], text: params[1], photo_data: params[2] });
        } else if (q.startsWith('delete from reviews')) {
            sqlDb.reviews = sqlDb.reviews.filter(r => r.id !== params[0]);
        }
    }

    async function initSqlEngine() {
        sqlDb = loadDatabaseFromStorage();
        const passRows = sqlQueryAll("SELECT v FROM settings WHERE k = 'admin_hash'");
        if (!passRows.length) {
            const hash = await sha256Hex(DEFAULT_ADMIN_PASS);
            sqlExec("INSERT INTO settings (k, v) VALUES ('admin_hash', ?)", [hash]);
            await persistSqlDatabase();
        }
    }

    function readFileAsDataURL(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
    }

    function makeSlug(str) {
        const map = {
            'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'zh','з':'z','и':'i','й':'y',
            'к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f',
            'х':'kh','ц':'ts','ч':'ch','ш':'sh','щ':'shch','ы':'y','э':'e','ю':'yu','я':'ya'
        };
        const clean = String(str || '').toLowerCase().split('').map(c => map[c] || c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        return (clean || 'item') + '-' + Date.now().toString().slice(-4);
    }

    function formatDisplayDate(isoDate) {
        if (!isoDate) return '';
        const parts = isoDate.split('-');
        return parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : isoDate;
    }

    const programsData = {
        school: {
            emoji: '🎓',
            age: 'Возраст: 5–7 лет • 8 занятий в месяц по 45 минут',
            title: 'Подготовка к школе',
            lead: 'Занимаемся грамотой, математикой и окружающим миром, осваиваем навыки, которые помогут ребёнку увереннее перейти к школьному обучению.',
            outcomes: [
                'Освоение грамоты, звукового анализа и основ чтения',
                'Математика, логика, состав числа и последовательность действий',
                'Развитие речи, кругозора и знаний об окружающем мире',
                'Умение слушать инструкцию педагога и удерживать внимание 45 минут'
            ],
            format: [
                'Занятия проходят онлайн, 2 раза в неделю по 45 минут (абонемент — 8 занятий)',
                'Мини-группа до 3 детей (6 000 ₽/мес) или индивидуально (12 000 ₽/мес)',
                'Первый месяц со скидкой 20% — 4 800 ₽ вместо 6 000 ₽',
                'Акция «Вместе выгоднее»: два курса со скидкой 1 000 ₽ (11 000 ₽ вместо 12 000 ₽)'
            ],
            prices: [
                { name: 'Первое занятие', price: '0 ₽', sub: 'Бесплатный пробный урок онлайн', desc: 'Поработаю с ребёнком, расскажу, что уже получается хорошо и чему стоит уделить внимание.', featured: false },
                { name: 'Первый месяц (-20%)', price: '4 800 ₽', sub: 'вместо 6 000 ₽ • 8 занятий по 45 мин', desc: 'Пробный месяц по спеццене в мини-группе до 3 детей, чтобы познакомиться с курсом.', featured: true },
                { name: 'Групповые / Индивидуально', price: '6 000 ₽ / 12 000 ₽', sub: 'абонемент на месяц • 8 занятий', desc: 'Мини-группа до 3 детей — 6 000 ₽. Индивидуальные уроки (45 мин только с вашим ребёнком) — 12 000 ₽.', featured: false }
            ]
        },
        calligraphy: {
            emoji: '✒️',
            age: 'Каллиграфия онлайн • 8 занятий в месяц по 45 минут',
            title: 'Каллиграфия: аккуратный школьный почерк',
            lead: 'Ребёнку трудно писать разборчиво? Буквам не хватает ровности, строка «уезжает», а письмо занимает много времени? Постепенно работаем над школьным почерком — чтобы ребёнку было легче писать аккуратно и уверенно.',
            outcomes: [
                'Тренировать руку и графомоторные навыки',
                'Работать над элементами букв и их правильным написанием',
                'Выполнять узоры в клетке и упражнения в косую линейку',
                'Заниматься с прописями, кистью и заданиями для обеих рук'
            ],
            format: [
                'Это курс именно про школьное письмо, а не про декоративные шрифты',
                'На онлайн-занятии я вижу, как ребёнок выполняет задания, и подсказываю, что поправить',
                'Встречаемся два раза в неделю по 45 минут. Абонемент на месяц — 8 занятий',
                'Выгодно в паре: Каллиграфия (7 000 ₽) + «Супер память» (5 000 ₽) = 11 000 ₽ вместо 12 000 ₽'
            ],
            prices: [
                { name: 'Первое занятие', price: '0 ₽', sub: 'Бесплатный пробный урок онлайн', desc: 'Посмотрим почерк, положение руки и подберём задания с учётом того, что ребёнок уже умеет.', featured: false },
                { name: 'Абонемент на месяц', price: '7 000 ₽', sub: '8 занятий по 45 минут • 2 раза в неделю', desc: 'Полный месяц занятий по каллиграфии. Первый пробный месяц со скидкой 20% — 5 600 ₽.', featured: true },
                { name: 'Два курса — выгоднее', price: '11 000 ₽ / 12 000 ₽', sub: 'скидка 1 000 ₽ на два абонемента', desc: 'Каллиграфия + Супер память — 11 000 ₽ (вместо 12 000 ₽). Каллиграфия + курс за 6 000 ₽ — 12 000 ₽.', featured: false }
            ]
        },
        reading: {
            emoji: '📖',
            age: 'С нуля • 8 занятий в месяц по 45 минут',
            title: 'Обучение чтению с нуля',
            lead: 'Знакомимся с буквами и звуками, учимся соединять их в слоги и слова, постепенно переходим к предложениям и текстам.',
            outcomes: [
                'Знакомство с буквами и звуками через понятные образы без путаницы',
                'Плавное соединение букв в слоги и осознанное чтение слов',
                'Постепенный переход к чтению предложений и небольших текстов',
                'Развитие фонематического слуха, внимания и интереса к книгам'
            ],
            format: [
                'Онлайн-занятия 2 раза в неделю по 45 минут (абонемент — 8 занятий)',
                'Мини-группа до 3 детей (6 000 ₽/мес) или индивидуальный формат (12 000 ₽/мес)',
                'Первый месяц со скидкой 20% — 4 800 ₽ вместо 6 000 ₽',
                'Акция «Вместе выгоднее»: два курса со скидкой 1 000 ₽ (11 000 ₽ вместо 12 000 ₽)'
            ],
            prices: [
                { name: 'Первое занятие', price: '0 ₽', sub: 'Бесплатный пробный урок онлайн', desc: 'Определим, что ребёнку уже удаётся, и подберём подходящий старт.', featured: false },
                { name: 'Первый месяц (-20%)', price: '4 800 ₽', sub: 'вместо 6 000 ₽ • 8 занятий по 45 мин', desc: 'Пробный месяц по специальной цене в мини-группе до 3 детей.', featured: true },
                { name: 'Групповые / Индивидуально', price: '6 000 ₽ / 12 000 ₽', sub: 'абонемент на месяц • 8 занятий', desc: 'Мини-группа до 3 детей — 6 000 ₽. Индивидуальные уроки (45 мин) — 12 000 ₽.', featured: false }
            ]
        },
        memory: {
            emoji: '🧠',
            age: 'Для детей от 4 лет • 8 занятий в месяц по 35 минут',
            title: 'Супер память и внимание',
            lead: 'Ребёнку бывает трудно сосредоточиться на задании, запомнить инструкцию или вспомнить то, что он только что увидел? На занятиях тренируем память и внимание через разные задания — ребёнок запоминает, ищет детали, сравнивает и рассуждает.',
            outcomes: [
                'Запоминать и воспроизводить слова и картинки',
                'Искать нужные буквы и символы в таблицах и корректурных заданиях',
                'Продолжать логические ряды, находить лишнее и отличия',
                'Учиться дольше удерживать внимание на задании и замечать детали'
            ],
            format: [
                'Задания меняются: ребёнок не просто снова и снова повторяет один и тот же тип упражнения',
                'Занятия проходят онлайн в мини-группе до трёх детей — вижу работу каждого участника',
                'Встречаемся два раза в неделю по 35 минут. Абонемент на месяц — 8 занятий (5 000 ₽)',
                'Акция «Вместе выгоднее»: курс за 6 000 ₽ + «Супер память» = 10 000 ₽ вместо 11 000 ₽'
            ],
            prices: [
                { name: 'Первое занятие', price: '0 ₽', sub: 'Бесплатный пробный урок онлайн', desc: 'Познакомимся в игровом формате и посмотрим, как ребёнок удерживает внимание.', featured: false },
                { name: 'Абонемент на месяц', price: '5 000 ₽', sub: '8 занятий по 35 минут • мини-группа до 3 детей', desc: 'Первый пробный месяц со скидкой 20% — 4 000 ₽ вместо 5 000 ₽.', featured: true },
                { name: 'Два курса — выгоднее', price: '10 000 ₽ / 11 000 ₽', sub: 'скидка 1 000 ₽ при покупке двух курсов', desc: 'Супер память + курс за 6 000 ₽ = 10 000 ₽. Супер память + Каллиграфия = 11 000 ₽.', featured: false }
            ]
        },
        speedreading: {
            emoji: '🚀',
            age: 'Для детей • 8 занятий в месяц по 45 минут',
            title: 'Скорочтение для детей',
            lead: 'Развиваем темп чтения вместе с пониманием прочитанного и вниманием к тексту.',
            outcomes: [
                'Увеличение темпа чтения без потери смысла прочитанного',
                'Глубокое понимание текста и умение пересказывать своими словами',
                'Тренировка внимания к деталям, расширения поля зрения и артикуляции',
                'Уверенная и быстрая работа с параграфами и задачами в школе'
            ],
            format: [
                'Занятия проходят онлайн, 2 раза в неделю по 45 минут (абонемент — 8 занятий)',
                'Мини-группа до 3 детей (6 000 ₽/мес) или индивидуально (12 000 ₽/мес)',
                'Первый месяц со скидкой 20% — 4 800 ₽ вместо 6 000 ₽',
                'Акция «Вместе выгоднее»: два курса со скидкой 1 000 ₽ (11 000 ₽ вместо 12 000 ₽)'
            ],
            prices: [
                { name: 'Первое занятие', price: '0 ₽', sub: 'Бесплатный пробный урок онлайн', desc: 'Проверим текущий темп чтения, понимание текста и подберём формат.', featured: false },
                { name: 'Первый месяц (-20%)', price: '4 800 ₽', sub: 'вместо 6 000 ₽ • 8 занятий по 45 мин', desc: 'Пробный месяц по спеццене в мини-группе до 3 детей.', featured: true },
                { name: 'Групповые / Индивидуально', price: '6 000 ₽ / 12 000 ₽', sub: 'абонемент на месяц • 8 занятий', desc: 'Мини-группа до 3 детей — 6 000 ₽. Индивидуальные уроки (45 мин) — 12 000 ₽.', featured: false }
            ]
        },
        mental: {
            emoji: '🧮',
            age: 'Онлайн • 8 занятий в месяц по 45 минут',
            title: 'Ментальная арифметика онлайн',
            lead: 'Учимся считать на абакусе и в уме, тренируем концентрацию и последовательность действий.',
            outcomes: [
                'Уверенный счёт на счётах абакус и переход к быстрому ментальному счёту в уме',
                'Высокая концентрация внимания и тренировка последовательности действий',
                'Синхронная работа логики и образного мышления',
                'Учебная онлайн-платформа для закрепления навыков между уроками'
            ],
            format: [
                'Занятия проходят онлайн 2 раза в неделю по 45 минут (абонемент — 8 занятий)',
                'На ментальной арифметике используем специальную учебную платформу',
                'Мини-группа до 3 детей (6 000 ₽/мес) или индивидуальные занятия (12 000 ₽/мес)',
                'Первый месяц со скидкой 20% — 4 800 ₽ вместо 6 000 ₽'
            ],
            prices: [
                { name: 'Первое занятие', price: '0 ₽', sub: 'Бесплатный пробный урок онлайн', desc: 'Познакомим ребёнка с абакусом и проведём первое игровое занятие.', featured: false },
                { name: 'Первый месяц (-20%)', price: '4 800 ₽', sub: 'вместо 6 000 ₽ • 8 занятий по 45 мин', desc: 'Пробный месяц по специальной цене в мини-группе до 3 детей.', featured: true },
                { name: 'Групповые / Индивидуально', price: '6 000 ₽ / 12 000 ₽', sub: 'абонемент на месяц • 8 занятий', desc: 'Мини-группа до 3 детей — 6 000 ₽. Индивидуальные уроки (45 мин) — 12 000 ₽.', featured: false }
            ]
        }
    };
    // --- Навигация и отдельные страницы ---
    const seoPages = {
        home: { title: 'НейрON — Подготовка к школе, каллиграфия, чтение, скорочтение и ментальная арифметика онлайн' },
        program: { title: 'Программа и цены — «НейрON»' },
        'article-single': { title: 'Статья — «НейрON»' },
        'useful-single': { title: 'Полезный материал — «НейрON»' },
        about: { title: 'О нас — Педагог Яна Чеснакова | «НейрON»' },
        articles: { title: 'Статьи и новости — «НейрON»' },
        useful: { title: 'Полезное: материалы и файлы — «НейрON»' },
        reviews: { title: 'Отзывы родителей — «НейрON»' },
        partnership: { title: 'Партнёрство — «НейрON»' },
        contacts: { title: 'Контакты — «НейрON»' }
    };

    const pageViews = document.querySelectorAll('.page-view');
    const mainNav = document.getElementById('mainNav');
    const burgerBtn = document.getElementById('burgerBtn');

    function switchPage(pageKey, updateHash = true) {
        if (!seoPages[pageKey]) pageKey = 'home';
        pageViews.forEach(s => s.classList.toggle('active', s.id === `page-${pageKey}`));
        document.querySelectorAll('.nav-link').forEach(l => l.classList.toggle('active', l.dataset.page === pageKey));
        if (!['program', 'article-single', 'useful-single'].includes(pageKey)) {
            document.title = seoPages[pageKey].title;
        }
        if (updateHash) history.pushState({ page: pageKey }, '', `#${pageKey}`);
        if (mainNav) mainNav.classList.remove('open');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function openBookingModal(subjectText) {
        const titleEl = document.getElementById('modalTitle');
        const subjEl = document.getElementById('modalSubject');
        const modal = document.getElementById('modalBackdrop');
        if (titleEl) titleEl.textContent = subjectText || 'Записаться на занятие';
        if (subjEl) subjEl.value = subjectText || 'Бесплатное занятие';
        if (modal) modal.classList.add('open');
    }

    function openProgramDetail(progKey) {
        const data = programsData[progKey] || programsData.school;
        document.getElementById('progDetailEmoji').textContent = data.emoji;
        document.getElementById('progDetailAge').textContent = data.age;
        document.getElementById('progDetailTitle').textContent = data.title;
        document.getElementById('progDetailLead').textContent = data.lead;
        document.getElementById('progDetailOutcomes').innerHTML = data.outcomes.map(i => `<li>${escapeHTML(i)}</li>`).join('');
        document.getElementById('progDetailFormat').innerHTML = data.format.map(i => `<li>${escapeHTML(i)}</li>`).join('');

        document.getElementById('progPricingGrid').innerHTML = data.prices.map(p => `
            <article class="cobalt-card card-space ${p.featured ? 'price-card-featured' : ''}">
                <div>
                    ${p.featured ? '<span class="mini-tag">Популярный выбор</span>' : ''}
                    <h3>${escapeHTML(p.name)}</h3>
                    <div class="price-amount">${escapeHTML(p.price)}</div>
                    <div class="price-sub">${escapeHTML(p.sub)}</div>
                    <p style="margin-top:8px;">${escapeHTML(p.desc)}</p>
                </div>
                <button type="button" class="btn ${p.featured ? 'btn-cobalt-cta' : 'btn-pill-cyan'} full-width"
                    data-book-open="${escapeHTML(data.title)} — ${escapeHTML(p.name)}">Записаться</button>
            </article>
        `).join('');

        document.querySelectorAll('#progPricingGrid [data-book-open]').forEach(btn => {
            btn.addEventListener('click', () => openBookingModal(btn.dataset.bookOpen));
        });

        document.querySelectorAll('.prog-sw-btn').forEach(b => b.classList.toggle('active', b.dataset.programOpen === progKey));
        document.title = `${data.title} — Программа и цены | НейрON`;
        switchPage('program', false);
        history.pushState({ page: 'program', prog: progKey }, '', `#program-${progKey}`);
    }

    // --- Статьи: карточки + страница «Подробнее» с обязательным упоминанием группы ВК в конце ---
    const defaultArticles = [
        {
            id: 0,
            slug: 'probnoe-zanyatie-diagnostika',
            title: 'Открыт набор на бесплатные пробные занятия!',
            pub_date: '2026-03-01',
            content: 'На первом бесплатном уроке мы знакомимся с ребёнком в спокойной игровой форме. Педагог смотрит, что уже получается уверенно, где есть пробелы, и даёт родителям подробную обратную связь.\n\nЗанятия проходят онлайн 2 раза в неделю по 45 минут. На первый месяц действует скидка 20% — 4 800 ₽ вместо 6 000 ₽.',
            media_type: 'none',
            media_data: ''
        },
        {
            id: 0,
            slug: 'kurs-kalligrafiya-shkolny-pocherk',
            title: 'Курс «Каллиграфия»: аккуратный школьный почерк без слёз',
            pub_date: '2026-02-24',
            content: 'Курс каллиграфии направлен именно на аккуратное школьное письмо, а не на декоративные шрифты.\n\nМы тренируем руку и графомоторные навыки, выполняем узоры в клетке, упражнения в косую линейку и задания для обеих рук. Встречаемся онлайн 2 раза в неделю по 45 минут.',
            media_type: 'none',
            media_data: ''
        },
        {
            id: 0,
            slug: 'aktsiya-vmeste-vygodnee',
            title: 'Акция «Вместе выгоднее»: скидка 1 000 ₽ на два курса',
            pub_date: '2026-02-18',
            content: 'Многие родители выбирают сразу два взаимодополняющих направления — например, «Каллиграфия + Супер память» (11 000 ₽ вместо 12 000 ₽) или «Подготовка к школе + Чтение» (11 000 ₽ вместо 12 000 ₽).\n\nНапишите нам, чтобы подобрать удобное расписание для вашего ребёнка.',
            media_type: 'none',
            media_data: ''
        }
    ];

    const vkMentionFooterHtml = `
        <div class="vk-article-footer-box">
            <p>💙 Ещё больше полезных упражнений, видеоразборов и новостей нашей школы смотрите в официальном сообществе ВКонтакте <strong>«НейрON»</strong>!</p>
            <a href="https://vk.com" target="_blank" rel="noopener" class="btn btn-pill-cyan">Перейти в группу ВК ↗</a>
        </div>
    `;

    function getAllArticlesList() {
        const dbItems = sqlQueryAll("SELECT * FROM articles ORDER BY pub_date DESC, id DESC");
        return dbItems.length ? dbItems : defaultArticles;
    }

    function openSingleArticle(slug) {
        const list = getAllArticlesList();
        const art = list.find(a => a.slug === slug) || list[0];
        if (!art) return;

        let mediaHtml = '';
        if (art.media_type === 'video' && art.media_data) {
            mediaHtml = `<video controls preload="metadata" class="single-article-media" src="${art.media_data}"></video>`;
        } else if (art.media_type === 'image' && art.media_data) {
            mediaHtml = `<img src="${art.media_data}" alt="${escapeHTML(art.title)}" class="single-article-media">`;
        }

        const box = document.getElementById('singleArticleContainer');
        if (box) {
            box.innerHTML = `
                <div class="news-meta-row"><span>📅 ${escapeHTML(formatDisplayDate(art.pub_date))}</span><span>Статья «НейрON»</span></div>
                <h1>${escapeHTML(art.title)}</h1>
                ${mediaHtml}
                <div class="single-article-body">${escapeHTML(art.content)}</div>
                ${vkMentionFooterHtml}
                <div style="margin-top: 6px;">
                    <button type="button" class="btn btn-cobalt-cta" id="singleArtBookBtn">Записаться на бесплатное занятие</button>
                </div>
            `;
            document.getElementById('singleArtBookBtn').addEventListener('click', () => openBookingModal(`Запись после статьи: ${art.title}`));
        }

        document.title = `${art.title} | Статьи НейрON`;
        switchPage('article-single', false);
        history.pushState({ page: 'article-single', slug: art.slug }, '', `#article-${art.slug}`);
    }
    function renderArticles() {
        const list = getAllArticlesList();
        const homeGrid = document.getElementById('homeArticlesGrid');
        const allGrid = document.getElementById('allArticlesGrid');
        const adminList = document.getElementById('adminArticlesList');

        const buildCard = (item) => {
            let thumb = '';
            if (item.media_type === 'image' && item.media_data) {
                thumb = `<img src="${item.media_data}" alt="${escapeHTML(item.title)}" class="news-card-img" loading="lazy">`;
            } else if (item.media_type === 'video' && item.media_data) {
                thumb = `<video muted preload="metadata" class="news-card-img" src="${item.media_data}"></video>`;
            }
            const shortText = item.content.length > 125 ? item.content.slice(0, 125).trim() + '...' : item.content;
            return `
                <article class="cobalt-card program-click-card card-space" data-open-article="${escapeHTML(item.slug)}" tabindex="0" role="button">
                    <div>
                        ${thumb}
                        <div class="news-meta-row" style="margin-top:6px;"><span>📅 ${escapeHTML(formatDisplayDate(item.pub_date))}</span><span>Подробнее →</span></div>
                        <h3 style="margin-top:5px;">${escapeHTML(item.title)}</h3>
                        <p style="margin-top:5px;">${escapeHTML(shortText)}</p>
                    </div>
                </article>
            `;
        };

        if (homeGrid) homeGrid.innerHTML = list.slice(0, 3).map(buildCard).join('');
        if (allGrid) allGrid.innerHTML = list.map(buildCard).join('');

        document.querySelectorAll('[data-open-article]').forEach(card => {
            card.addEventListener('click', () => openSingleArticle(card.dataset.openArticle));
        });

        if (adminList) {
            const dbRows = sqlQueryAll("SELECT id, title, pub_date FROM articles ORDER BY pub_date DESC, id DESC");
            adminList.innerHTML = dbRows.map(item => `
                <div class="adm-news-item">
                    <span><strong>${escapeHTML(item.title)}</strong> <small>(${escapeHTML(formatDisplayDate(item.pub_date))})</small></span>
                    <button type="button" class="btn-small-danger" data-del-art="${item.id}">Удалить</button>
                </div>
            `).join('') || '<p class="form-note">Добавьте первую статью через форму выше.</p>';

            adminList.querySelectorAll('[data-del-art]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    sqlExec("DELETE FROM articles WHERE id = ?", [Number(btn.dataset.delArt)]);
                    await persistSqlDatabase();
                    renderArticles();
                    showToast('Статья удалена из SQL-базы.');
                });
            });
        }
    }

    // --- Полезное: карточки + страница «Подробнее» + скачивание нескольких файлов + ВК в конце ---
    const defaultUseful = [
        {
            id: 0,
            slug: 'neyro-razminka-palchikov',
            title: 'Нейро-разминка для пальчиков и внимания перед уроками',
            pub_date: '2026-03-01',
            description: 'Короткий комплекс упражнений для синхронизации полушарий мозга и подготовки руки к аккуратному письму. Добавьте свои материалы и файлы для скачивания через панель управления.',
            preview_type: 'none',
            preview_data: '',
            files_json: '[]'
        }
    ];

    function getAllUsefulList() {
        const dbItems = sqlQueryAll("SELECT * FROM useful ORDER BY pub_date DESC, id DESC");
        return dbItems.length ? dbItems : defaultUseful;
    }

    function openSingleUseful(slug) {
        const list = getAllUsefulList();
        const item = list.find(u => u.slug === slug) || list[0];
        if (!item) return;

        let mediaHtml = '';
        if (item.preview_type === 'video' && item.preview_data) {
            mediaHtml = `<video controls preload="metadata" class="single-article-media" src="${item.preview_data}"></video>`;
        } else if (item.preview_type === 'image' && item.preview_data) {
            mediaHtml = `<img src="${item.preview_data}" alt="${escapeHTML(item.title)}" class="single-article-media">`;
        }

        let files = [];
        try { files = JSON.parse(item.files_json || '[]'); } catch (e) {}

        const filesHtml = files.length ? `
            <div class="useful-files-list">
                <strong style="color: var(--cyan-accent); font-size: 0.92rem;">Прикреплённые материалы для скачивания:</strong>
                ${files.map(f => `
                    <div class="useful-file-box">
                        <span>📎 ${escapeHTML(f.name)}</span>
                        <div class="useful-file-actions">
                            <a href="${f.data}" download="${escapeHTML(f.name)}" class="btn btn-cobalt-cta">Скачать файл ↓</a>
                        </div>
                    </div>
                `).join('')}
            </div>
        ` : '';

        const box = document.getElementById('singleUsefulContainer');
        if (box) {
            box.innerHTML = `
                <div class="news-meta-row"><span>📅 ${escapeHTML(formatDisplayDate(item.pub_date))}</span><span>Полезное «НейрON»</span></div>
                <h1>${escapeHTML(item.title)}</h1>
                ${mediaHtml}
                <div class="single-article-body">${escapeHTML(item.description)}</div>
                ${filesHtml}
                ${vkMentionFooterHtml}
            `;
        }

        document.title = `${item.title} | Полезное НейрON`;
        switchPage('useful-single', false);
        history.pushState({ page: 'useful-single', slug: item.slug }, '', `#useful-${item.slug}`);
    }

    function renderUseful() {
        const list = getAllUsefulList();
        const grid = document.getElementById('usefulMaterialsGrid');
        const adminList = document.getElementById('adminUsefulList');

        if (grid) {
            grid.innerHTML = list.map(item => {
                let mediaHtml = '';
                if (item.preview_type === 'video' && item.preview_data) {
                    mediaHtml = `<video muted preload="metadata" class="news-card-img" src="${item.preview_data}"></video>`;
                } else if (item.preview_type === 'image' && item.preview_data) {
                    mediaHtml = `<img src="${item.preview_data}" alt="${escapeHTML(item.title)}" class="news-card-img" loading="lazy">`;
                }
                let files = [];
                try { files = JSON.parse(item.files_json || '[]'); } catch (e) {}
                const shortDesc = item.description.length > 140 ? item.description.slice(0, 140).trim() + '...' : item.description;

                return `
                    <article class="cobalt-card program-click-card card-space" data-open-useful="${escapeHTML(item.slug)}" tabindex="0" role="button">
                        <div>
                            ${mediaHtml}
                            <div class="news-meta-row" style="margin-top:6px;">
                                <span>📅 ${escapeHTML(formatDisplayDate(item.pub_date))} ${files.length ? `• 📎 Файлов: ${files.length}` : ''}</span>
                                <span>Подробнее →</span>
                            </div>
                            <h3 style="margin-top:5px;">${escapeHTML(item.title)}</h3>
                            <p style="margin-top:5px;">${escapeHTML(shortDesc)}</p>
                        </div>
                    </article>
                `;
            }).join('');

            document.querySelectorAll('[data-open-useful]').forEach(card => {
                card.addEventListener('click', () => openSingleUseful(card.dataset.openUseful));
            });
        }

        if (adminList) {
            const dbRows = sqlQueryAll("SELECT id, title, pub_date FROM useful ORDER BY pub_date DESC, id DESC");
            adminList.innerHTML = dbRows.map(item => `
                <div class="adm-news-item">
                    <span>📁 <strong>${escapeHTML(item.title)}</strong> <small>(${escapeHTML(formatDisplayDate(item.pub_date))})</small></span>
                    <button type="button" class="btn-small-danger" data-del-useful="${item.id}">Удалить</button>
                </div>
            `).join('') || '<p class="form-note">Добавьте первый полезный материал через форму выше.</p>';

            adminList.querySelectorAll('[data-del-useful]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    sqlExec("DELETE FROM useful WHERE id = ?", [Number(btn.dataset.delUseful)]);
                    await persistSqlDatabase();
                    renderUseful();
                    showToast('Материал удалён из SQL-базы.');
                });
            });
        }
    }
    // --- Отзывы: вывод на главной (#homeReviewsGrid) и во вкладке «Отзывы» (#reviewsContainer) ---
    const defaultReviews = [
        {
            id: 0,
            author: 'Елена Смирнова (мама Артёма, 7 лет)',
            text: 'Сын за месяц начал читать целыми словами и полюбил уроки! Раньше за прописи было не усадить, а теперь сам ждёт занятия. Огромное спасибо за терпение и игру!',
            photo_data: 'review1.jpg'
        },
        {
            id: 0,
            author: 'Мария Волкова (мама Софии, 6 лет)',
            text: 'Почерк стал ровным и аккуратным, дочка сама просит включить онлайн-занятие по каллиграфии! Очень понятная подача и тёплая атмосфера на каждом уроке.',
            photo_data: 'review2.jpg'
        }
    ];

    let visibleReviewsLimit = 6;

    function renderReviews() {
        const dbReviews = sqlQueryAll("SELECT * FROM reviews ORDER BY id DESC");
        const combined = [...dbReviews, ...defaultReviews];

        const badge = document.getElementById('reviewsRatingBadge');
        if (badge) badge.textContent = `Рейтинг 5,0 ★ • Всего отзывов: ${combined.length}`;

        const buildCard = (item) => `
            <article class="cobalt-card review-side-card">
                <div class="review-screenshot-wrap">
                    <img src="${item.photo_data || 'logo.png'}" alt="Отзыв ${escapeHTML(item.author)}" loading="lazy">
                    <span class="rev-photo-tag">Отзыв из ВК</span>
                </div>
                <div class="review-text-side">
                    <span class="rev-badge">★★★★★</span>
                    <h3>${escapeHTML(item.author)}</h3>
                    <p>«${escapeHTML(item.text)}»</p>
                </div>
            </article>
        `;

        const container = document.getElementById('reviewsContainer');
        const loadMoreWrap = document.getElementById('reviewsLoadMoreWrap');
        const homeRevGrid = document.getElementById('homeReviewsGrid');
        const adminList = document.getElementById('adminReviewsList');

        if (container) {
            container.innerHTML = combined.slice(0, visibleReviewsLimit).map(buildCard).join('');
            if (loadMoreWrap) loadMoreWrap.style.display = combined.length > visibleReviewsLimit ? 'block' : 'none';
        }
        if (homeRevGrid) homeRevGrid.innerHTML = combined.slice(0, 4).map(buildCard).join('');

        if (adminList) {
            adminList.innerHTML = dbReviews.map(item => `
                <div class="adm-news-item">
                    <span><strong>${escapeHTML(item.author)}</strong></span>
                    <button type="button" class="btn-small-danger" data-del-rev="${item.id}">Удалить</button>
                </div>
            `).join('') || '<p class="form-note">Добавленных вручную отзывов пока нет.</p>';

            adminList.querySelectorAll('[data-del-rev]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    sqlExec("DELETE FROM reviews WHERE id = ?", [Number(btn.dataset.delRev)]);
                    await persistSqlDatabase();
                    renderReviews();
                    showToast('Отзыв удалён.');
                });
            });
        }
    }

    const loadMoreBtn = document.getElementById('loadMoreReviewsBtn');
    if (loadMoreBtn) {
        loadMoreBtn.addEventListener('click', () => {
            visibleReviewsLimit += 6;
            renderReviews();
        });
    }

    // --- Список заявок в SQL-базе ---
    function renderLeadsAdmin() {
        const listEl = document.getElementById('adminLeadsList');
        if (!listEl) return;
        const rows = sqlQueryAll("SELECT * FROM leads ORDER BY id DESC");
        listEl.innerHTML = rows.map(r => `
            <div class="adm-news-item">
                <div>
                    <strong>${escapeHTML(r.name)}</strong> — <span style="color:var(--cyan-accent);">${escapeHTML(r.phone)}</span><br>
                    <small>${escapeHTML(r.note || 'Без примечания')} • ${escapeHTML(r.source)} (${escapeHTML(r.created_at)})</small>
                </div>
                <button type="button" class="btn-small-danger" data-del-lead="${r.id}">Удалить</button>
            </div>
        `).join('') || '<p class="form-note">Заявок пока нет. Все отправленные с сайта заявки появятся здесь.</p>';

        listEl.querySelectorAll('[data-del-lead]').forEach(btn => {
            btn.addEventListener('click', async () => {
                sqlExec("DELETE FROM leads WHERE id = ?", [Number(btn.dataset.delLead)]);
                await persistSqlDatabase();
                renderLeadsAdmin();
                showToast('Заявка удалена из SQL-базы.');
            });
        });
    }

    // --- Применение сохранённых текстов, картинок и ссылок мессенджеров из SQL ---
    function applyAllSqlSettings() {
        const rows = sqlQueryAll("SELECT k, v FROM settings");
        const map = {};
        rows.forEach(r => { map[r.k] = r.v; });

        document.querySelectorAll('[data-edit-key]').forEach(el => {
            const val = map['text_' + el.dataset.editKey];
            if (val) el.textContent = val;
        });
        document.querySelectorAll('[data-img-key]').forEach(img => {
            const url = map['img_' + img.dataset.imgKey];
            if (url) img.src = url;
        });
        if (map.link_max) {
            document.querySelectorAll('[data-messenger-link="max"]').forEach(a => a.href = map.link_max);
            const inp = document.getElementById('maxLinkInput');
            if (inp) inp.value = map.link_max;
        }
        if (map.link_tg) {
            document.querySelectorAll('[data-messenger-link="tg"]').forEach(a => a.href = map.link_tg);
            const inp = document.getElementById('tgLinkInput');
            if (inp) inp.value = map.link_tg;
        }
    }

    // --- Незаметный вход в админ-панель по нажатию на слово «Защищено» в конце сайта ---
    const adminBackdrop = document.getElementById('adminBackdrop');
    const adminLoginBox = document.getElementById('adminLoginBox');
    const adminDashboard = document.getElementById('adminDashboard');
    const secretTrigger = document.getElementById('secretAdminTrigger');

    function updateAdminUI() {
        adminLoginBox.style.display = isAdminLoggedIn ? 'none' : 'block';
        adminDashboard.style.display = isAdminLoggedIn ? 'block' : 'none';
        if (isAdminLoggedIn) {
            renderLeadsAdmin();
            renderArticles();
            renderUseful();
            renderReviews();
        }
    }

    if (secretTrigger && adminBackdrop) {
        secretTrigger.addEventListener('click', () => {
            updateAdminUI();
            adminBackdrop.classList.add('open');
        });
    }

    document.getElementById('adminClose')?.addEventListener('click', () => adminBackdrop.classList.remove('open'));

    document.getElementById('adminLoginForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const enteredHash = await sha256Hex(document.getElementById('adminPassInput').value);
        const stored = sqlQueryAll("SELECT v FROM settings WHERE k = 'admin_hash'");
        if (stored.length && stored[0].v === enteredHash) {
            isAdminLoggedIn = true;
            e.target.reset();
            updateAdminUI();
            showToast('Доступ в панель управления открыт!');
        } else {
            showToast('Неверный пароль!');
        }
    });

    document.getElementById('adminLogoutBtn')?.addEventListener('click', () => {
        isAdminLoggedIn = false;
        updateAdminUI();
        adminBackdrop.classList.remove('open');
        showToast('Вы вышли из панели управления');
    });

    document.querySelectorAll('.adm-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.adm-tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.adm-pane').forEach(p => p.classList.remove('active'));
            tab.classList.add('active');
            document.getElementById(`adm-pane-${tab.dataset.admTab}`)?.classList.add('active');
        });
    });
    // Установка сегодняшней даты по умолчанию в полях выбора даты в админке
    const todayIso = new Date().toISOString().split('T')[0];
    if (document.getElementById('artDateInput')) document.getElementById('artDateInput').value = todayIso;
    if (document.getElementById('usefulDateInput')) document.getElementById('usefulDateInput').value = todayIso;

    // Добавление статьи с датой и фото/видео сверху
    document.getElementById('addArticleForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = document.getElementById('artTitleInput').value.trim();
        const pubDate = document.getElementById('artDateInput').value || todayIso;
        const content = document.getElementById('artContentInput').value.trim();
        const file = document.getElementById('artMediaFile').files[0];

        let mediaType = 'none';
        let mediaData = '';
        if (file) {
            mediaType = file.type.startsWith('video/') ? 'video' : 'image';
            mediaData = await readFileAsDataURL(file);
        }

        sqlExec(
            "INSERT INTO articles (slug, title, pub_date, content, media_type, media_data) VALUES (?, ?, ?, ?, ?, ?)",
            [makeSlug(title), title, pubDate, content, mediaType, mediaData]
        );
        await persistSqlDatabase();
        e.target.reset();
        document.getElementById('artDateInput').value = todayIso;
        renderArticles();
        showToast('Статья добавлена в SQL-базу!');
    });

    // Добавление полезного материала с датой, фото/видео сверху и несколькими файлами для скачивания
    document.getElementById('addUsefulForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = document.getElementById('usefulTitleInput').value.trim();
        const pubDate = document.getElementById('usefulDateInput').value || todayIso;
        const desc = document.getElementById('usefulDescInput').value.trim();
        const prevFile = document.getElementById('usefulPreviewFile').files[0];
        const docFiles = Array.from(document.getElementById('usefulDocFiles').files || []);

        let previewType = 'none';
        let previewData = '';
        if (prevFile) {
            previewType = prevFile.type.startsWith('video/') ? 'video' : 'image';
            previewData = await readFileAsDataURL(prevFile);
        }

        const attachedFiles = [];
        for (const f of docFiles) {
            const dataUrl = await readFileAsDataURL(f);
            attachedFiles.push({ name: f.name, data: dataUrl });
        }

        sqlExec(
            "INSERT INTO useful (slug, title, pub_date, description, preview_type, preview_data, files_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [makeSlug(title), title, pubDate, desc, previewType, previewData, JSON.stringify(attachedFiles)]
        );
        await persistSqlDatabase();
        e.target.reset();
        document.getElementById('usefulDateInput').value = todayIso;
        renderUseful();
        showToast('Полезный материал и файлы сохранены!');
    });

    // Добавление отзыва в админке
    document.getElementById('adminAddReviewForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const author = document.getElementById('admRevAuthor').value.trim();
        const text = document.getElementById('admRevText').value.trim();
        const photoFile = document.getElementById('admRevPhoto').files[0];
        const photoData = photoFile ? await readFileAsDataURL(photoFile) : '';

        sqlExec("INSERT INTO reviews (author, text, photo_data) VALUES (?, ?, ?)", [author, text, photoData]);
        await persistSqlDatabase();
        e.target.reset();
        renderReviews();
        showToast('Отзыв добавлен!');
    });
    // Редактирование текстов и ссылок MAX / Telegram
    const editableLabels = {
        heroTitle: 'Главная — Главный заголовок',
        heroSubtitle: 'Главная — Подзаголовок',
        heroBtnText: 'Главная — Кнопка записи',
        dir1Title: 'Направление 1 — Заголовок', dir1Desc: 'Направление 1 — Описание',
        dir2Title: 'Направление 2 — Заголовок', dir2Desc: 'Направление 2 — Описание',
        dir3Title: 'Направление 3 — Заголовок', dir3Desc: 'Направление 3 — Описание',
        dir4Title: 'Направление 4 — Заголовок', dir4Desc: 'Направление 4 — Описание',
        dir5Title: 'Направление 5 — Заголовок', dir5Desc: 'Направление 5 — Описание',
        dir6Title: 'Направление 6 — Заголовок', dir6Desc: 'Направление 6 — Описание',
        aboutTitle: 'О нас — Заголовок',
        partnerTitle: 'Партнёрство — Заголовок', partnerLead: 'Партнёрство — Подзаголовок',
        contactInfo: 'Контакты — Описание сообщества ВК'
    };

    const textKeySelect = document.getElementById('textKeySelect');
    const textValueInput = document.getElementById('textValueInput');
    if (textKeySelect && textValueInput) {
        Object.entries(editableLabels).forEach(([k, v]) => {
            const o = document.createElement('option');
            o.value = k;
            o.textContent = v;
            textKeySelect.appendChild(o);
        });
        const syncTextBox = () => {
            const el = document.querySelector(`[data-edit-key="${textKeySelect.value}"]`);
            textValueInput.value = el ? el.textContent.trim() : '';
        };
        textKeySelect.addEventListener('change', syncTextBox);
        syncTextBox();

        document.getElementById('saveTextBtn')?.addEventListener('click', async () => {
            sqlExec("INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)", ['text_' + textKeySelect.value, textValueInput.value.trim()]);
            await persistSqlDatabase();
            applyAllSqlSettings();
            showToast('Текст сохранён в SQL-базе!');
        });
    }

    document.getElementById('saveMessengersBtn')?.addEventListener('click', async () => {
        const maxUrl = document.getElementById('maxLinkInput').value.trim();
        const tgUrl = document.getElementById('tgLinkInput').value.trim();
        if (maxUrl) sqlExec("INSERT OR REPLACE INTO settings (k, v) VALUES ('link_max', ?)", [maxUrl]);
        if (tgUrl) sqlExec("INSERT OR REPLACE INTO settings (k, v) VALUES ('link_tg', ?)", [tgUrl]);
        await persistSqlDatabase();
        applyAllSqlSettings();
        showToast('Ссылки MAX и Telegram обновлены!');
    });

    // Замена картинок и логотипа
    document.getElementById('uploadSiteImageForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const key = document.getElementById('imageKeySelect').value;
        const file = document.getElementById('imageUploadFile').files[0];
        if (!file) return;
        const dataUrl = await readFileAsDataURL(file);
        sqlExec("INSERT OR REPLACE INTO settings (k, v) VALUES (?, ?)", ['img_' + key, dataUrl]);
        await persistSqlDatabase();
        applyAllSqlSettings();
        e.target.reset();
        showToast('Изображение обновлено!');
    });

       document.getElementById('savePassBtn')?.addEventListener('click', async () => {
        const newPass = document.getElementById('newAdminPass').value;
        if (newPass.length < 4) return showToast('Пароль должен быть не короче 4 символов!');
        const hash = await sha256Hex(newPass);
        sqlExec("INSERT OR REPLACE INTO settings (k, v) VALUES ('admin_hash', ?)", [hash]);
        await persistSqlDatabase();
        document.getElementById('newAdminPass').value = '';
        showToast('Новый пароль установлен!');
    });


    document.getElementById('exportSqlBtn')?.addEventListener('click', () => {
        if (!sqlDb) return;
        const blob = new Blob([sqlDb.export()], { type: 'application/x-sqlite3' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `neuron_backup_${todayIso}.sqlite`;
        a.click();
        showToast('Файл SQL-базы скачан!');
    });

    // --- Сохранение всех форм заявок с сайта в SQL-базу ---
    document.querySelectorAll('.sql-lead-form').forEach(form => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const name = form.querySelector('[name="leadName"]')?.value.trim() || '';
            const phone = form.querySelector('[name="leadPhone"]')?.value.trim() || '';
            const note = form.querySelector('[name="leadNote"]')?.value.trim() || '';
            const source = form.dataset.source || 'Сайт';
            const nowStr = new Date().toLocaleString('ru-RU');

            sqlExec(
                "INSERT INTO leads (name, phone, note, source, created_at) VALUES (?, ?, ?, ?, ?)",
                [name, phone, note, source, nowStr]
            );
            await persistSqlDatabase();
            form.reset();
            document.getElementById('modalBackdrop')?.classList.remove('open');
            showToast('Заявка успешно отправлена! Педагог скоро свяжется с вами.');
        });
    });

    // --- Обработчики навигации, программ и модального окна записи ---
    document.querySelectorAll('[data-page]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            switchPage(link.dataset.page);
        });
    });

    document.querySelectorAll('[data-program-open]').forEach(el => {
        el.addEventListener('click', () => openProgramDetail(el.dataset.programOpen));
    });

    document.querySelectorAll('[data-book-open]').forEach(btn => {
        btn.addEventListener('click', () => openBookingModal(btn.dataset.bookOpen));
    });

    document.getElementById('modalClose')?.addEventListener('click', () => {
        document.getElementById('modalBackdrop')?.classList.remove('open');
    });

    if (burgerBtn && mainNav) {
        burgerBtn.addEventListener('click', () => mainNav.classList.toggle('open'));
    }

    const handleRoute = () => {
        const hash = location.hash.replace('#', '');
        if (hash.startsWith('program-')) {
            openProgramDetail(hash.replace('program-', ''));
        } else if (hash.startsWith('article-')) {
            openSingleArticle(hash.replace('article-', ''));
        } else if (hash.startsWith('useful-')) {
            openSingleUseful(hash.replace('useful-', ''));
        } else {
            switchPage(hash || 'home', false);
        }
    };
    window.addEventListener('popstate', handleRoute);

    // Запуск SQL-движка и отрисовка сайта
    await initSqlEngine();
    applyAllSqlSettings();
    renderArticles();
    renderUseful();
    renderReviews();
    handleRoute();
});
