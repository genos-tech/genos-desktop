// Loaded before the app in every test (launch.ts). Never part of the app.
//
// Node's fetch library is loaded when it is first used. Under Playwright, which holds back the
// app's "ready" and gives it from its debugger connection, that first use now and then found no
// `performance` object: the library then never loaded, every `Response` threw, and the app's own
// pages showed Chromium's error page. Started without Playwright, the app has not done this.
// Loading the library here, before anything else runs, keeps the test tool out of the way.
void new Response();
