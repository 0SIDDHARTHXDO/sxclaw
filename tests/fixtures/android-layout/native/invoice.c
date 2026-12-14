#include <jni.h>
extern int total(int quantity, int price);
JNIEXPORT jint JNICALL Java_com_sxclaw_sample_InvoiceView_subtotal(JNIEnv *env, jclass type) {
    return total(6, 7);
}
