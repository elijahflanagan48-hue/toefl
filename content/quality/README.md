# Контроль качества заданий (Reading и Build a Sentence)

Новое или изменённое задание не показывается ученикам, пока не пройдёт проверку вслепую. `content/build.mjs` сравнивает отпечаток
(то, что видит ученик, и ключ) с `reviewed.json`; непроверенное получает статус `pretest` и пишется в строке `QUALITY GATE`.

1. Сгенерировать задания и запустить `node content/build.mjs`. Автоматические правила (`lib.mjs`, riskCheck) останавливают сборку:
   - Complete the Words: пропуск на this/these/those, that/this после before/at/after, two/ten, More/Most в начале предложения, имя собственное;
   - вопросы: ключ самый длинный более чем в 30% новой партии, перекос позиций A–D, «all of the above», ссылка на «первый вариант» в разборе;
   - Build a Sentence: меньше 4 карточек, повтор предложения из банка, мало вопросов или много лишних слов в партии.
2. `node content/import/ctw-check.mjs` — список пропусков, куда по буквам подходит другое частое слово. Прочитать глазами.
3. `node content/quality/export.mjs /tmp/review` — файлы без ключей. Каждый файл отдаётся отдельному проверяющему, который не видел ключей
   (правила в `RULES.md`, ответ — JSON в `/tmp/review/out`).
4. `node content/quality/accept.mjs /tmp/review/out` — расхождения с ключами и пометки. Каждое разобрать: исправить задание и проверить его ещё раз
   или, если проверяющий явно неправ, принять вручную: `--ok=ID,ID`. Затем то же с `--write`.
5. Снова `node content/build.mjs`: строки `QUALITY GATE` быть не должно. Закоммитить вместе с `reviewed.json`.

Править `reviewed.json` руками и принимать всю партию через `--ok` нельзя: тогда фильтр теряет смысл.
Listening проверяется отдельно и через этот фильтр не проходит.

## Email и Academic Discussion (ключей нет)
- Сборка сравнивает темы по словам (`topicPairs`) и останавливается на похожих. Если темы на самом деле разные, пара записывается в `topics-ok.json`.
- Скрипт не видит повторов, сказанных другими словами. Поэтому новую партию вместе со списком всех тем читает отдельный проверяющий: повторы по смыслу,
  ясность задания, противоположные позиции двух студентов, факты, уровень лексики.
- Повтор, который уже был на сайте, не переписывать: его id добавить в `content/mocks/old.json`, новой теме дать новый номер.

## Listening, Speaking, explanations (28.12.2026)
- Every active Listening item was solved blind (1428 questions, 0 disagreements with the keys); all Russian explanations of the bank were audited against the keys.
- `content/build.mjs` stops when an active Listening explanation quotes words that are not in the transcript, or when two or more options of a question end in padding ("in the end", "by itself", "at that time", "in most cases", "for most people").
- An item whose RECORDING has a mistake is hidden (Listening: `status: "pretest"`, Speaking: `content/mocks/old.json`) until it is recorded again: L-CONV-A-077, L-CONV-C-145, L-TALK-C-109, L-TALK-B-122, S-LRP-A-065, S-LRP-A-075, S-LRP-B-037.
