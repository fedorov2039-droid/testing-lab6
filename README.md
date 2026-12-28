# Лабораторная работа 6. Вариант 20

Федоров Максим Анатольевич, БАС2301

[Отчет в PDF](./report.pdf)

## Запуски GitHub Actions

| Этап | Коммит | GitHub Actions | collect | e2e | Passed / Failed / Skipped |
|---|---|---|---|---|---|
| А. Исходный запуск | `a83c3dd` | [Открыть запуск А](https://github.com/fedorov2039-droid/testing-lab6/actions/runs/52316579697) | success | failure | 2 / 4 / 0 |
| Б. Учебная ошибка | `d37f080` | [Открыть запуск Б](https://github.com/fedorov2039-droid/testing-lab6/actions/runs/52317201382) | success | failure | 1 / 5 / 0 |
| В. Исправление | `d829cba` | [Открыть запуск В](https://github.com/fedorov2039-droid/testing-lab6/actions/runs/52317754345) | success | failure | 2 / 4 / 0 |

В Б в T01 временно заменено ожидание заголовка с «Каталог» на «Учебная ошибка». После возврата ожидания в В тест T01 снова прошел. T03-T06 фиксируют дефекты магазина во всех трех запусках.

## Установка и локальный запуск

Нужны Git, Node.js и npm. Версия Playwright 1.66.0. Образ CI `mcr.microsoft.com/playwright:v1.66.0-noble`.

~~~powershell
npm ci
npx playwright --version
npx playwright install chromium
npx playwright test --project=chromium --list
~~~

Задайте локально переменные `STUDENT_NAME` и `STUDENT_GROUP`. В GitHub Actions используются секреты репозитория с такими же именами.

~~~powershell
npx playwright test --project=chromium
npx playwright show-report playwright-report
~~~

Локальный прогон сохраняет JUnit в `junit.xml`. Трассировки, снимки и видео упавших тестов находятся в `test-results/`.

## Workflow

`collect` выводит версии инструментов и публикует список T01-T06 как артефакт `tests-list`. `e2e` запускает Chromium после успешного `collect`. Результаты находятся в журнале шага «Запуск Chromium». Локальный запуск выполняется в другое время, поскольку корзина учетной записи общая.

## Вариант 20. Повторная покупка

В T06 оформляются два заказа одинакового состава на разных получателей. Тест сохраняет обе ссылки и открывает каждую после второй покупки. В А и В у обеих покупок совпал ID, а по первой ссылке после повторной покупки отображался второй получатель. В журнал выводятся короткие коды идентификаторов и признаки совпадения получателей.
