# Проверка готовых MP3 (обязательна перед выкладкой записей)
Проверяются файлы, которые лежат в приложении (`app/public/audio`), а не исходники.

    pip install numpy pocketsphinx          # плюс ffmpeg; папка /tmp/w должна существовать
    python3 noise.py  out.json ../../../app/public/audio/L/*.mp3    # run > 0.25 = шум
    python3 voiced.py out.json ../../../app/public/audio/L/*.mp3    # unv > 1.0 = звук есть, голоса нет: смотреть спектр
    python3 hoarse.py ../../../app/public/audio/S/*.mp3             # хриплый голос с шипением: слова читаются, но слышен шум
    python3 text.py L 60                                             # miss >= 4 = реплика не читается

В text.py слова не из словаря (résumé, tsunami, mangrove) дают ложные «лишние» слова; важен столбец `miss`.
После замены записи на Mac её нужно перенести и сюда: 2.11.2026 было исправлено 23 файла, а в приложение они не попали.
