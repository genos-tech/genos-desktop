// Apple's own sign-in window (ASWebAuthenticationSession) for the Mac app (MIP-4061). It runs in
// the app's own process, because macOS gives an https return only to the app that the site's link
// file names. It uses the default browser when that one can return over https, and Safari if not.
//
// In JavaScript (src/main/macReturn.ts):
//   available(): boolean                  macOS 14.4 or later
//   start(url, host, path, window, done): boolean
//       done(returnUrl | null, failure)   once: failure "" with a URL, "cancelled" when the person
//                                         closed the window, else what macOS said
//   cancel(): void                        closes the window; `done` is then not called
#import <AppKit/AppKit.h>
#import <AuthenticationServices/AuthenticationServices.h>
#include <node_api.h>

#include <atomic>
#include <memory>
#include <string>

@interface GenosAuthAnchor : NSObject <ASWebAuthenticationPresentationContextProviding>
@property(nonatomic, strong) NSWindow *window;
@end

@implementation GenosAuthAnchor
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:
    (ASWebAuthenticationSession *)session {
    return self.window;
}
@end

namespace {

struct Outcome {
    std::string url;
    std::string failure;
};

/** One window: its answer is taken once, by the completion handler or by `cancel`. */
struct Attempt {
    std::atomic<bool> over{false};
    napi_threadsafe_function done = nullptr;

    void finish(Outcome *outcome) {
        if (over.exchange(true)) {
            delete outcome;
            return;
        }
        if (outcome && napi_call_threadsafe_function(done, outcome, napi_tsfn_nonblocking) != napi_ok) {
            delete outcome;
        }
        napi_release_threadsafe_function(done, napi_tsfn_release);
    }
};

ASWebAuthenticationSession *session = nil;
GenosAuthAnchor *anchor = nil;
std::shared_ptr<Attempt> attempt;

void CallDone(napi_env env, napi_value callback, void *, void *data) {
    std::unique_ptr<Outcome> outcome(static_cast<Outcome *>(data));
    if (env == nullptr || callback == nullptr) return;
    napi_value argv[2], receiver;
    napi_get_undefined(env, &receiver);
    if (outcome->url.empty()) {
        napi_get_null(env, &argv[0]);
    } else {
        napi_create_string_utf8(env, outcome->url.c_str(), outcome->url.size(), &argv[0]);
    }
    napi_create_string_utf8(env, outcome->failure.c_str(), outcome->failure.size(), &argv[1]);
    napi_call_function(env, receiver, callback, 2, argv, nullptr);
}

bool Text(napi_env env, napi_value value, std::string *out) {
    size_t length = 0;
    if (napi_get_value_string_utf8(env, value, nullptr, 0, &length) != napi_ok) return false;
    std::string text(length + 1, '\0');
    if (napi_get_value_string_utf8(env, value, &text[0], length + 1, &length) != napi_ok) return false;
    text.resize(length);
    *out = text;
    return true;
}

NSString *ToString(const std::string &text) {
    return [NSString stringWithUTF8String:text.c_str()];
}

napi_value Boolean(napi_env env, bool value) {
    napi_value result;
    napi_get_boolean(env, value, &result);
    return result;
}

void Close() {
    if (attempt) attempt->finish(nullptr);
    attempt.reset();
    [session cancel];
    session = nil;
    anchor = nil;
}

napi_value Available(napi_env env, napi_callback_info) {
    if (@available(macOS 14.4, *)) return Boolean(env, true);
    return Boolean(env, false);
}

napi_value Start(napi_env env, napi_callback_info info) {
    size_t argc = 5;
    napi_value argv[5];
    napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
    std::string url, host, path;
    void *handle = nullptr;
    size_t handleLength = 0;
    napi_valuetype callbackType = napi_undefined;
    if (argc != 5 || !Text(env, argv[0], &url) || !Text(env, argv[1], &host) ||
        !Text(env, argv[2], &path) ||
        napi_get_buffer_info(env, argv[3], &handle, &handleLength) != napi_ok ||
        handleLength != sizeof(void *) || napi_typeof(env, argv[4], &callbackType) != napi_ok ||
        callbackType != napi_function) {
        napi_throw_type_error(env, nullptr, "start(url, host, path, window, done)");
        return nullptr;
    }

    if (@available(macOS 14.4, *)) {
        Close();
        // What BrowserWindow.getNativeWindowHandle() holds on a Mac: the window's content view.
        NSView *view = *static_cast<NSView *__unsafe_unretained *>(handle);
        NSURL *start = [NSURL URLWithString:ToString(url)];
        if (view == nil || view.window == nil || start == nil) return Boolean(env, false);

        auto mine = std::make_shared<Attempt>();
        napi_value name;
        napi_create_string_utf8(env, "genosAuthSession", NAPI_AUTO_LENGTH, &name);
        if (napi_create_threadsafe_function(env, argv[4], nullptr, name, 0, 1, nullptr, nullptr,
                                            nullptr, CallDone, &mine->done) != napi_ok) {
            return Boolean(env, false);
        }

        ASWebAuthenticationSession *next = [[ASWebAuthenticationSession alloc]
                  initWithURL:start
                     callback:[ASWebAuthenticationSessionCallback callbackWithHTTPSHost:ToString(host)
                                                                                  path:ToString(path)]
            completionHandler:^(NSURL *returned, NSError *error) {
                Outcome *outcome = new Outcome();
                if (returned != nil) {
                    outcome->url = returned.absoluteString.UTF8String;
                } else {
                    // A person closing the window has no reason attached. An app that the site's
                    // link file does not name gets the same code, with a reason.
                    NSString *reason = error.userInfo[NSLocalizedFailureReasonErrorKey];
                    bool closed =
                        [error.domain isEqualToString:ASWebAuthenticationSessionErrorDomain] &&
                        error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin &&
                        reason == nil;
                    outcome->failure =
                        closed ? "cancelled"
                               : [NSString stringWithFormat:@"%@ %ld %@", error.domain,
                                                            static_cast<long>(error.code),
                                                            reason ?: @""]
                                     .UTF8String;
                }
                mine->finish(outcome);
            }];
        anchor = [GenosAuthAnchor new];
        anchor.window = view.window;
        next.presentationContextProvider = anchor;
        // The browser's own cookies: a person already signed in at Google stays so.
        next.prefersEphemeralWebBrowserSession = NO;
        attempt = mine;
        session = next;
        if (![next start]) {
            Close();
            return Boolean(env, false);
        }
        return Boolean(env, true);
    }
    return Boolean(env, false);
}

napi_value Cancel(napi_env env, napi_callback_info) {
    Close();
    napi_value result;
    napi_get_undefined(env, &result);
    return result;
}

napi_value Init(napi_env env, napi_value exports) {
    const napi_property_descriptor functions[] = {
        {"available", nullptr, Available, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"start", nullptr, Start, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
        {"cancel", nullptr, Cancel, nullptr, nullptr, nullptr, napi_enumerable, nullptr},
    };
    napi_define_properties(env, exports, 3, functions);
    return exports;
}

}  // namespace

NAPI_MODULE(genos_auth_session, Init)
