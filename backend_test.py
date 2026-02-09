#!/usr/bin/env python3
"""
Backend API Testing for PDF DSA App
Testing TTS, OCR, and basic endpoints
"""

import requests
import sys
import json
import base64
from datetime import datetime
from typing import Dict, Any

# Read backend URL from frontend .env
try:
    with open('/app/frontend/.env', 'r') as f:
        content = f.read()
        for line in content.split('\n'):
            if line.startswith('REACT_APP_BACKEND_URL='):
                BACKEND_URL = line.split('=', 1)[1]
                break
        else:
            BACKEND_URL = "http://localhost:8001"
except:
    BACKEND_URL = "http://localhost:8001"

API_BASE = f"{BACKEND_URL}/api"

class PDFDSAAPITester:
    def __init__(self):
        self.tests_run = 0
        self.tests_passed = 0
        self.backend_url = BACKEND_URL
        self.api_base = API_BASE
        
    def run_test(self, name: str, method: str, endpoint: str, expected_status: int, 
                data: Dict[Any, Any] = None, timeout: int = 30) -> tuple:
        """Run a single API test"""
        url = f"{self.api_base}/{endpoint.lstrip('/')}"
        headers = {'Content-Type': 'application/json'}
        
        self.tests_run += 1
        print(f"\n🔍 Testing {name}...")
        print(f"   URL: {url}")
        
        try:
            if method == 'GET':
                response = requests.get(url, headers=headers, timeout=timeout)
            elif method == 'POST':
                response = requests.post(url, json=data, headers=headers, timeout=timeout)
            else:
                print(f"❌ Unsupported method: {method}")
                return False, {}
            
            print(f"   Status: {response.status_code}")
            
            success = response.status_code == expected_status
            if success:
                self.tests_passed += 1
                print(f"✅ PASSED - {name}")
                
                # Try to parse JSON response
                try:
                    response_data = response.json()
                    print(f"   Response keys: {list(response_data.keys()) if response_data else 'Empty response'}")
                    return True, response_data
                except:
                    return True, {"raw_content": response.content[:200]}
            else:
                print(f"❌ FAILED - {name}")
                print(f"   Expected: {expected_status}, Got: {response.status_code}")
                try:
                    error_data = response.json()
                    print(f"   Error: {error_data}")
                except:
                    print(f"   Raw response: {response.text[:200]}")
                return False, {}
                
        except requests.exceptions.Timeout:
            print(f"❌ FAILED - {name} (Timeout after {timeout}s)")
            return False, {}
        except requests.exceptions.ConnectionError:
            print(f"❌ FAILED - {name} (Connection Error)")
            return False, {}
        except Exception as e:
            print(f"❌ FAILED - {name} (Exception: {str(e)})")
            return False, {}

    def test_api_root(self):
        """Test API root endpoint"""
        return self.run_test(
            "API Root",
            "GET", 
            "/",
            200
        )

    def test_status_endpoints(self):
        """Test status check endpoints"""
        # Test POST status
        status_data = {"client_name": f"test-client-{datetime.now().strftime('%H%M%S')}"}
        success, response = self.run_test(
            "Create Status Check",
            "POST",
            "/status",
            200,
            data=status_data
        )
        
        if not success:
            return False
            
        # Test GET status
        success, response = self.run_test(
            "Get Status Checks",
            "GET",
            "/status", 
            200
        )
        return success

    def test_tts_endpoint(self):
        """Test TTS endpoint with valid request"""
        tts_data = {
            "text": "Ciao, questo è un test del sistema text-to-speech per PDF DSA.",
            "voice": "nova",
            "speed": 1.0,
            "model": "tts-1"
        }
        
        success, response = self.run_test(
            "TTS Generation - Nova Voice",
            "POST",
            "/tts",
            200,
            data=tts_data,
            timeout=45  # TTS can take longer
        )
        
        if success and response:
            if 'audio_base64' in response:
                audio_len = len(response['audio_base64'])
                print(f"   Generated audio base64 length: {audio_len}")
                if audio_len > 1000:  # Should be substantial
                    print("   ✅ Audio data looks valid")
                    return True
                else:
                    print("   ❌ Audio data too short")
                    return False
            else:
                print("   ❌ No audio_base64 in response")
                return False
        return success

    def test_tts_new_voices(self):
        """Test new TTS voices: ash, coral, sage"""
        new_voices = ["ash", "coral", "sage"]
        all_passed = True
        
        for voice in new_voices:
            tts_data = {
                "text": f"Test della voce {voice} per il sistema PDF DSA.",
                "voice": voice,
                "speed": 1.0,
                "model": "tts-1"
            }
            
            success, response = self.run_test(
                f"TTS New Voice - {voice.capitalize()}",
                "POST",
                "/tts",
                200,
                data=tts_data,
                timeout=45
            )
            
            if success and response and 'audio_base64' in response:
                print(f"   ✅ Voice {voice} working - audio length: {len(response['audio_base64'])}")
            else:
                print(f"   ❌ Voice {voice} failed")
                all_passed = False
                
        return all_passed

    def test_tts_validation(self):
        """Test TTS input validation"""
        
        # Test empty text
        success, _ = self.run_test(
            "TTS Empty Text Validation",
            "POST",
            "/tts",
            400,
            data={"text": "", "voice": "nova"}
        )
        
        # Test invalid voice
        success2, _ = self.run_test(
            "TTS Invalid Voice Validation", 
            "POST",
            "/tts",
            400,
            data={"text": "test", "voice": "invalid_voice"}
        )
        
        # Test speed validation
        success3, _ = self.run_test(
            "TTS Speed Validation",
            "POST", 
            "/tts",
            400,
            data={"text": "test", "voice": "nova", "speed": 5.0}  # Too fast
        )
        
        return success and success2 and success3

    def test_ocr_endpoint(self):
        """Test OCR endpoint with sample base64 image"""
        # Create a simple base64 encoded test image (1x1 white pixel PNG)
        test_image_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
        
        ocr_data = {
            "image_base64": test_image_b64,
            "page_number": 1
        }
        
        success, response = self.run_test(
            "OCR Endpoint",
            "POST",
            "/ocr", 
            200,
            data=ocr_data,
            timeout=60  # OCR can take longer
        )
        
        if success and response:
            expected_keys = ['text', 'page_number', 'success']
            has_all_keys = all(key in response for key in expected_keys)
            if has_all_keys:
                print(f"   ✅ OCR response has all required fields")
                print(f"   OCR Success: {response.get('success', False)}")
                return True
            else:
                print(f"   ❌ OCR response missing keys. Got: {list(response.keys())}")
                return False
        return success

    def test_tts_stream_endpoint(self):
        """Test TTS streaming endpoint"""
        tts_data = {
            "text": "Test dello streaming TTS per PDF DSA.",
            "voice": "nova",
            "speed": 1.0
        }
        
        url = f"{self.api_base}/tts/stream"
        print(f"\n🔍 Testing TTS Stream Endpoint...")
        print(f"   URL: {url}")
        
        try:
            response = requests.post(url, json=tts_data, timeout=30)
            print(f"   Status: {response.status_code}")
            
            if response.status_code == 200:
                content_type = response.headers.get('content-type', '')
                content_length = len(response.content)
                
                print(f"   ✅ PASSED - TTS Stream")
                print(f"   Content-Type: {content_type}")
                print(f"   Content Length: {content_length} bytes")
                
                self.tests_passed += 1
                return True
            else:
                print(f"   ❌ FAILED - Expected 200, got {response.status_code}")
                return False
                
        except Exception as e:
            print(f"   ❌ FAILED - Exception: {str(e)}")
            return False
        finally:
            self.tests_run += 1

def main():
    print("=" * 60)
    print("🧪 PDF DSA Backend API Testing")
    print("=" * 60)
    
    tester = PDFDSAAPITester()
    
    print(f"Backend URL: {BACKEND_URL}")
    print(f"API Base: {API_BASE}")
    
    # Run all tests
    test_results = []
    
    # Basic connectivity
    test_results.append(("API Root", tester.test_api_root()))
    test_results.append(("Status Endpoints", tester.test_status_endpoints()))
    
    # TTS functionality  
    test_results.append(("TTS Basic", tester.test_tts_endpoint()))
    test_results.append(("TTS New Voices", tester.test_tts_new_voices()))
    test_results.append(("TTS Validation", tester.test_tts_validation()))
    test_results.append(("TTS Stream", tester.test_tts_stream_endpoint()))
    
    # OCR functionality
    test_results.append(("OCR Basic", tester.test_ocr_endpoint()))
    
    # Print summary
    print("\n" + "=" * 60)
    print("📊 TEST SUMMARY")
    print("=" * 60)
    
    for test_name, passed in test_results:
        status = "✅ PASS" if passed else "❌ FAIL"
        print(f"{test_name:20} {status}")
    
    print(f"\nTotal Tests: {tester.tests_run}")
    print(f"Passed: {tester.tests_passed}")
    print(f"Failed: {tester.tests_run - tester.tests_passed}")
    print(f"Success Rate: {(tester.tests_passed/tester.tests_run)*100:.1f}%" if tester.tests_run > 0 else "0.0%")
    
    # Detailed analysis
    failed_critical = []
    for test_name, passed in test_results:
        if not passed:
            if test_name in ["API Root", "TTS Basic", "OCR Basic"]:
                failed_critical.append(test_name)
    
    if failed_critical:
        print(f"\n⚠️  CRITICAL FAILURES: {', '.join(failed_critical)}")
        print("These failures may prevent the frontend from working properly.")
    
    if tester.tests_passed == tester.tests_run:
        print("\n🎉 All tests passed! Backend is ready for frontend integration.")
        return 0
    else:
        print(f"\n⚠️  {tester.tests_run - tester.tests_passed} test(s) failed. Check the issues above.")
        return 1

if __name__ == "__main__":
    sys.exit(main())