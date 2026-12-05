const SUPABASE_URL = "https://cmvmrabjfnkcskvxthay.supabase.co";
const SUPABASE_KEY = "sb_publishable_o63L_fwHm_62iV7Ea2MvjA_kkzoDL1J";
const GEMINI_API_KEY = "AQ.Ab8RN6Io-jT0m-Dhw-QWQXGHUKtiVHXur7Y31luX0azXaef7xQ";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const DEFAULT_AVATAR =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='400' height='500'><rect width='400' height='500' fill='%23182136'/><text x='50%' y='50%' font-size='84' fill='%239ca3af' text-anchor='middle' dominant-baseline='middle'>🎓</text></svg>"
  );

const CAMPUS_VIBES = [
  "Shawarma Runs 🌯",
  "Night Class 📚",
  "Afrobeats 🎶",
  "Tech & Coding 💻",
  "Football ⚽",
  "Gym & Fitness 💪",
  "Movies & Chill 🎬",
  "Photography 📸",
  "Foodie 🍲",
  "Fashion 👟",
  "Entrepreneur 💼",
  "Gaming 🎮"
];

let currentUser = null;
let myProfile = null;
let candidateList = [];
let currentCandidateIndex = 0;
let currentPhotoIndex = 0;
let lastPassedCandidate = null;
let activeChatPartner = null;
let chatInterval = null;
let activeFilters = { hostel: "ALL", level: "ALL", dept: "" };

function initVibePicker(containerId, selectedList = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = "";
  const selectedSet = new Set(selectedList || []);

  CAMPUS_VIBES.forEach((vibe) => {
    const chip = document.createElement("div");
    chip.className = `vibe-chip ${selectedSet.has(vibe) ? "selected" : ""}`;
    chip.innerText = vibe;
    chip.onclick = () => {
      if (chip.classList.contains("selected")) {
        chip.classList.remove("selected");
      } else {
        const count = container.querySelectorAll(".vibe-chip.selected").length;
        if (count < 5) chip.classList.add("selected");
      }
    };
    container.appendChild(chip);
  });
}

function getSelectedVibes(containerId) {
  return Array.from(document.querySelectorAll(`#${containerId} .vibe-chip.selected`)).map(
    (el) => el.innerText
  );
}

async function askGemini(promptText) {
  try {
    const endpoint =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" +
      encodeURIComponent(GEMINI_API_KEY);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }]
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch (e) {
    console.error("Gemini error:", e);
    return null;
  }
}

function showScreen(screenId) {
  document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
  document.getElementById(screenId).classList.add("active");

  document.getElementById("tabDiscover").classList.toggle("active", screenId === "swipeScreen");
  document.getElementById("tabLikes").classList.toggle("active", screenId === "likesScreen");
  document.getElementById("tabMatches").classList.toggle(
    "active",
    screenId === "matchesScreen" || screenId === "chatScreen"
  );
  document.getElementById("tabSettings").classList.toggle("active", screenId === "settingsScreen");

  const filterBtn = document.getElementById("filterBtn");
  if (filterBtn) {
    filterBtn.style.display = screenId === "swipeScreen" && myProfile ? "flex" : "none";
  }

  if (screenId !== "chatScreen" && chatInterval) {
    clearInterval(chatInterval);
    chatInterval = null;
  }
}

function hideFeedback(errId, statusId) {
  const errEl = document.getElementById(errId);
  const stEl = document.getElementById(statusId);
  if (errEl) errEl.style.display = "none";
  if (stEl) stEl.style.display = "none";
}

function showError(elId, msg) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerText = msg;
  el.style.display = "block";
}

function showStatus(elId, msg) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.innerText = msg;
  el.style.display = "block";
}

let isSignupMode = false;
let pendingPhoneNumber = null;

function normalizeIdentifier(rawInput) {
  const val = rawInput.trim();
  if (!val) return null;

  // Check if input is an email
  if (val.includes("@")) {
    return {
      type: "email",
      authEmail: val.toLowerCase(),
      phoneNumber: null
    };
  }

  // Normalize Nigerian or international phone numbers (e.g. 0803... -> 234803...)
  let digits = val.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("0") && digits.length === 11) {
    digits = "234" + digits.slice(1);
  }

  if (digits.length < 10 || digits.length > 15) return null;

  return {
    type: "phone",
    authEmail: `${digits}@phone.auchipoly.app`,
    phoneNumber: "+" + digits
  };
}

function switchAuthMode(signup) {
  isSignupMode = signup;
  hideFeedback("authError", "authStatus");
  document.getElementById("tabLoginMode").classList.toggle("active", !signup);
  document.getElementById("tabSignupMode").classList.toggle("active", signup);
  document.getElementById("authSubmitBtn").innerText = signup ? "Create Student Account" : "Log In";
  document.getElementById("forgotPwBtn").style.display = signup ? "none" : "block";
  document.getElementById("recoveryEmailWrap").style.display = signup ? "block" : "none";
}

function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isHidden = input.type === "password";
  input.type = isHidden ? "text" : "password";
  btn.innerText = isHidden ? "Hide" : "Show";
}

async function submitAuthForm() {
  const rawId = document.getElementById("authIdentifier").value;
  const password = document.getElementById("authPassword").value.trim();
  const recoveryEmail = document.getElementById("authRecoveryEmail")?.value.trim();
  hideFeedback("authError", "authStatus");

  const parsed = normalizeIdentifier(rawId);
  if (!parsed) {
    return showError("authError", "Enter a valid phone number (e.g. 08031234567) or email address.");
  }
  if (password.length < 6) {
    return showError("authError", "Password must be at least 6 characters.");
  }

  // If signing up with a phone number AND they supplied a real recovery email, use the real email so password reset works
  const finalAuthEmail =
    isSignupMode && parsed.type === "phone" && recoveryEmail && recoveryEmail.includes("@")
      ? recoveryEmail.toLowerCase()
      : parsed.authEmail;

  const { data, error } = isSignupMode
    ? await db.auth.signUp({
        email: finalAuthEmail,
        password,
        options: {
          data: { phone_number: parsed.phoneNumber }
        }
      })
    : await db.auth.signInWithPassword({
        email: parsed.authEmail,
        password
      });

  if (error) {
    if (error.message.toLowerCase().includes("invalid login credentials")) {
      return showError("authError", "Wrong phone/email or password. Try again or tap Forgot password.");
    }
    return showError("authError", error.message);
  }

  if (!data.session) {
    return showStatus(
      "authStatus",
      "Account created! Check your email to confirm, or disable Confirm Email in Supabase Auth settings, then log in."
    );
  }

  currentUser = data.user;
  pendingPhoneNumber = parsed.phoneNumber || data.user?.user_metadata?.phone_number || null;
  document.getElementById("authPassword").value = "";
  await checkProfile();
}

/* Forgot Password Flow */
function openForgotModal() {
  hideFeedback("forgotError", "forgotStatus");
  const typed = document.getElementById("authIdentifier").value.trim();
  document.getElementById("forgotEmailInput").value = typed.includes("@") ? typed : "";
  document.getElementById("forgotModal").classList.add("open");
}

function closeForgotModal() {
  document.getElementById("forgotModal").classList.remove("open");
}

async function sendPasswordReset() {
  hideFeedback("forgotError", "forgotStatus");
  const email = document.getElementById("forgotEmailInput").value.trim();

  if (!email || !email.includes("@")) {
    return showError("forgotError", "Enter the valid email address registered with your account.");
  }

  const { error } = await db.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin
  });

  if (error) return showError("forgotError", error.message);

  showStatus(
    "forgotStatus",
    "Password reset link sent! Check your email inbox (and spam folder) and tap the link."
  );
}

async function completePasswordReset() {
  hideFeedback("newPwError", null);
  const newPassword = document.getElementById("newPasswordInput").value.trim();

  if (newPassword.length < 6) {
    return showError("newPwError", "New password must be at least 6 characters.");
  }

  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) return showError("newPwError", error.message);

  document.getElementById("newPasswordInput").value = "";
  document.getElementById("resetPasswordModal").classList.remove("open");
  alert("Password updated! You are now signed in.");
  await checkProfile();
}

async function checkProfile() {
  if (!currentUser) return showScreen("authScreen");

  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .maybeSingle();

  if (error) {
    showScreen("profileScreen");
    initVibePicker("profVibes", []);
    return showError("profError", error.message);
  }

  if (!data) {
    showScreen("profileScreen");
    initVibePicker("profVibes", []);
  } else {
    myProfile = data;
    document.getElementById("bottomNav").style.display = "flex";
    await refreshBadges();
    await loadCandidates();
  }
}

async function refreshBadges() {
  if (!currentUser) return;

  const { data: myLikes } = await db
    .from("swipes")
    .select("swiped_id")
    .eq("swiper_id", currentUser.id)
    .eq("liked", true);

  const { data: likedMe } = await db
    .from("swipes")
    .select("swiper_id")
    .eq("swiped_id", currentUser.id)
    .eq("liked", true);

  const myLikeSet = new Set((myLikes || []).map((r) => r.swiped_id));
  const incomingOnly = (likedMe || []).filter((r) => !myLikeSet.has(r.swiper_id));
  const mutualCount = (likedMe || []).filter((r) => myLikeSet.has(r.swiper_id)).length;

  const likesBadge = document.getElementById("likesBadge");
  if (incomingOnly.length > 0) {
    likesBadge.innerText = incomingOnly.length;
    likesBadge.style.display = "flex";
  } else {
    likesBadge.style.display = "none";
  }

  const matchesBadge = document.getElementById("matchesBadge");
  if (mutualCount > 0) {
    matchesBadge.innerText = mutualCount;
    matchesBadge.style.display = "flex";
  } else {
    matchesBadge.style.display = "none";
  }
}

function openSettings() {
  showScreen("settingsScreen");
  hideFeedback("setError", "setStatus");

  document.getElementById("setAccountEmail").innerText = currentUser?.email || "Student Account";
  document.getElementById("setPreviewImg").src = myProfile?.photo_url || DEFAULT_AVATAR;

  if (myProfile) {
    document.getElementById("setName").value = myProfile.full_name || "";
    document.getElementById("setAge").value = myProfile.age || "";
    document.getElementById("setGender").value = myProfile.gender || "Female";
    document.getElementById("setInterest").value = myProfile.interested_in || "Everyone";
    document.getElementById("setDept").value = myProfile.department || "";
    document.getElementById("setLevel").value = myProfile.level || "ND 1";
    document.getElementById("setHostel").value = myProfile.hostel_area || "Sabongida Area";
    document.getElementById("setBio").value = myProfile.bio || "";
    initVibePicker("setVibes", myProfile.interests || []);
  }
}

function resizeImageToBase64(file, fallbackImg) {
  return new Promise((resolve) => {
    if (!file) return resolve(fallbackImg);
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxW = 520;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = () => resolve(fallbackImg);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(fallbackImg);
    reader.readAsDataURL(file);
  });
}
async function saveProfile(fromSettings = false) {
  const errId = fromSettings ? "setError" : "profError";
  const statusId = fromSettings ? "setStatus" : null;
  hideFeedback(errId, statusId);

  const prefix = fromSettings ? "set" : "prof";
  const full_name = document.getElementById(`${prefix}Name`)?.value.trim();
  const age = parseInt(document.getElementById(`${prefix}Age`)?.value, 10);
  const gender = document.getElementById(`${prefix}Gender`)?.value;
  const interested_in = document.getElementById(`${prefix}Interest`)?.value;
  const department = document.getElementById(`${prefix}Dept`)?.value.trim();
  const level = document.getElementById(`${prefix}Level`)?.value;
  const hostel_area = document.getElementById(`${prefix}Hostel`)?.value;
  const bio = document.getElementById(`${prefix}Bio`)?.value.trim();

  if (!full_name || !age || age < 18 || !department) {
    return showError(errId, "Please enter your Name, Age (18+), and Department.");
  }

  const screenId = fromSettings ? "settingsScreen" : "profileScreen";
  const btn = document.querySelector(`#${screenId} .primary-btn`);
  const defaultBtnText = fromSettings ? "Save Profile Changes" : "Save & Start Swiping";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Saving...";
  }

  try {
    const { data: { user } } = await db.auth.getUser();
    if (!user) throw new Error("Session expired. Please log in again.");

    let photo_url = myProfile?.photo_url || DEFAULT_AVATAR;
    const mainFile = document.getElementById(`${prefix}Photo`)?.files?.[0];
    if (mainFile) {
      photo_url = await resizeImageToBase64(mainFile, photo_url);
    }

    let extra_photos = Array.isArray(myProfile?.extra_photos) ? myProfile.extra_photos : [];
    const extraFiles = document.getElementById(`${prefix}ExtraPhotos`)?.files;
    if (extraFiles && extraFiles.length > 0) {
      extra_photos = [];
      for (const file of Array.from(extraFiles).slice(0, 2)) {
        const b64 = await resizeImageToBase64(file, null);
        if (b64) extra_photos.push(b64);
      }
    }

    const interests = Array.from(
      document.querySelectorAll(`#${prefix}Vibes .vibe-chip.selected`)
    ).map((el) => el.textContent.trim());

    const payload = {
      id: user.id,
      full_name,
      age,
      gender,
      interested_in,
      department,
      level,
      hostel_area,
      bio,
      interests,
      photo_url,
      extra_photos,
      phone_number: myProfile?.phone_number || pendingPhoneNumber || null
    };

    const { data, error } = await db
      .from("profiles")
      .upsert([payload], { onConflict: "id" })
      .select()
      .single();

    if (error) throw error;

    myProfile = data;
    document.getElementById("bottomNav").style.display = "flex";

    if (fromSettings) {
      document.getElementById("setPreviewImg").src = myProfile.photo_url || DEFAULT_AVATAR;
      showStatus("setStatus", "Profile updated!");
    } else if (typeof checkProfile === "function") {
      await checkProfile();
    } else {
      showScreen("swipeScreen");
    }
  } catch (err) {
    showError(errId, err.message || "Failed to save profile.");
    console.error("saveProfile error:", err);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = defaultBtnText;
    }
  }
}
/* Filters */
function toggleFilterModal(open) {
  const modal = document.getElementById("filterModal");
  if (open) {
    document.getElementById("filterHostel").value = activeFilters.hostel;
    document.getElementById("filterLevel").value = activeFilters.level;
    document.getElementById("filterDept").value = activeFilters.dept;
    modal.classList.add("open");
  } else {
    modal.classList.remove("open");
  }
}

async function applyFilters() {
  activeFilters.hostel = document.getElementById("filterHostel").value;
  activeFilters.level = document.getElementById("filterLevel").value;
  activeFilters.dept = document.getElementById("filterDept").value.trim().toLowerCase();

  const isFiltered =
    activeFilters.hostel !== "ALL" || activeFilters.level !== "ALL" || activeFilters.dept !== "";
  document.getElementById("filterBtn").classList.toggle("active-filter", isFiltered);

  toggleFilterModal(false);
  await loadCandidates();
}

async function resetFilters() {
  activeFilters = { hostel: "ALL", level: "ALL", dept: "" };
  document.getElementById("filterBtn").classList.remove("active-filter");
  toggleFilterModal(false);
  await loadCandidates();
}

/* Discover Deck */
async function loadCandidates() {
  showScreen("swipeScreen");
  if (!currentUser || !myProfile) return;

  const { data: swipedRows } = await db
    .from("swipes")
    .select("swiped_id")
    .eq("swiper_id", currentUser.id);

  const swipedIds = new Set((swipedRows || []).map((r) => r.swiped_id));
  swipedIds.add(currentUser.id);

  let query = db.from("profiles").select("*");
  if (myProfile.interested_in !== "Everyone") {
    query = query.eq("gender", myProfile.interested_in);
  }
  if (activeFilters.hostel !== "ALL") {
    query = query.eq("hostel_area", activeFilters.hostel);
  }
  if (activeFilters.level !== "ALL") {
    query = query.eq("level", activeFilters.level);
  }

  const { data: allProfiles } = await query;
  candidateList = (allProfiles || []).filter((p) => {
    if (swipedIds.has(p.id)) return false;
    if (activeFilters.dept && !(p.department || "").toLowerCase().includes(activeFilters.dept)) {
      return false;
    }
    return true;
  });

  currentCandidateIndex = 0;
  currentPhotoIndex = 0;
  renderCandidate();
}

function getProfilePhotos(profile) {
  const list = [profile.photo_url || DEFAULT_AVATAR];
  if (Array.isArray(profile.extra_photos)) {
    profile.extra_photos.forEach((src) => {
      if (src) list.push(src);
    });
  }
  return list;
}

function renderCandidate() {
  const container = document.getElementById("cardContainer");
  const controls = document.getElementById("swipeControls");

  if (currentCandidateIndex >= candidateList.length) {
    controls.style.display = "none";
    container.innerHTML = `
      <div class="empty-state">
        <h3>You're all caught up! 🎓</h3>
        <p>No more students match your current filters right now. Adjust filters or refresh to check for new sign-ups.</p>
        <button class="primary-btn" style="margin-top:16px;" onclick="loadCandidates()">Refresh Deck</button>
      </div>`;
    return;
  }

  controls.style.display = "flex";
  const p = candidateList[currentCandidateIndex];
  const photos = getProfilePhotos(p);
  if (currentPhotoIndex >= photos.length) currentPhotoIndex = 0;

  const barsHtml =
    photos.length > 1
      ? `<div class="photo-bars">${photos
          .map((_, idx) => `<div class="photo-bar ${idx === currentPhotoIndex ? "active" : ""}"></div>`)
          .join("")}</div>`
      : "";

  const vibesHtml = (p.interests || [])
    .slice(0, 4)
    .map((v) => `<span class="pill accent">${v}</span>`)
    .join("");

  container.innerHTML = `
    <div class="swipe-card" id="activeSwipeCard">
      ${barsHtml}
      <div class="stamp like" id="likeStamp">LIKE</div>
      <div class="stamp pass" id="passStamp">PASS</div>
      <div class="tap-zones">
        <div class="tap-left" onclick="cyclePhoto(-1)"></div>
        <div class="tap-right" onclick="cyclePhoto(1)"></div>
      </div>
      <img src="${photos[currentPhotoIndex]}" class="swipe-photo" alt="${p.full_name}" />
      <div class="card-gradient">
        <div class="card-top-row">
          <div class="card-name">${p.full_name} <span>${p.age}</span></div>
          <button class="expand-bio-btn" onclick="toggleCardBio(event)" title="More info">ⓘ</button>
        </div>
        <div class="card-meta">
          <span class="pill">${p.level} • ${p.department}</span>
          <span class="pill">📍 ${p.hostel_area}</span>
          ${vibesHtml}
        </div>
        <p class="card-bio" id="activeCardBio">${p.bio || "Auchi Poly student"}</p>
      </div>
    </div>`;

  attachSwipeGestures();
}

function cyclePhoto(dir) {
  const p = candidateList[currentCandidateIndex];
  if (!p) return;
  const photos = getProfilePhotos(p);
  if (photos.length <= 1) return;
  currentPhotoIndex = (currentPhotoIndex + dir + photos.length) % photos.length;
  renderCandidate();
}

function toggleCardBio(e) {
  e.stopPropagation();
  document.getElementById("activeCardBio")?.classList.toggle("expanded");
}

function attachSwipeGestures() {
  const card = document.getElementById("activeSwipeCard");
  if (!card) return;
  let startX = 0;
  let currentX = 0;
  let dragging = false;

  const onStart = (x) => {
    startX = x;
    currentX = 0;
    dragging = true;
    card.classList.add("dragging");
  };

  const onMove = (x) => {
    if (!dragging) return;
    currentX = x - startX;
    const rotate = currentX * 0.05;
    card.style.transform = `translateX(${currentX}px) rotate(${rotate}deg)`;

    const likeStamp = document.getElementById("likeStamp");
    const passStamp = document.getElementById("passStamp");
    if (likeStamp) likeStamp.style.opacity = Math.min(1, Math.max(0, currentX / 90));
    if (passStamp) passStamp.style.opacity = Math.min(1, Math.max(0, -currentX / 90));
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    card.classList.remove("dragging");

    if (currentX > 95) {
      animateAndSwipe(true);
    } else if (currentX < -95) {
      animateAndSwipe(false);
    } else {
      card.style.transform = "";
      const likeStamp = document.getElementById("likeStamp");
      const passStamp = document.getElementById("passStamp");
      if (likeStamp) likeStamp.style.opacity = 0;
      if (passStamp) passStamp.style.opacity = 0;
    }
  };

  card.addEventListener("touchstart", (e) => onStart(e.touches[0].clientX), { passive: true });
  card.addEventListener("touchmove", (e) => onMove(e.touches[0].clientX), { passive: true });
  card.addEventListener("touchend", onEnd);
}

async function animateAndSwipe(liked) {
  const card = document.getElementById("activeSwipeCard");
  if (card) {
    card.style.transform = `translateX(${liked ? 420 : -420}px) rotate(${liked ? 18 : -18}deg)`;
    card.style.opacity = "0";
  }
  setTimeout(() => submitSwipe(liked), 180);
}

async function submitSwipe(liked, explicitTarget = null) {
  const target = explicitTarget || candidateList[currentCandidateIndex];
  if (!target || !currentUser) return;

  const { error } = await db
    .from("swipes")
    .insert([{ swiper_id: currentUser.id, swiped_id: target.id, liked }]);

  if (error) {
    console.error("Swipe error:", error.message);
    return;
  }

  if (!explicitTarget) {
    lastPassedCandidate = liked ? null : target;
    currentCandidateIndex++;
    currentPhotoIndex = 0;
    renderCandidate();
  }

  if (liked) {
    const { data: mutual } = await db
      .from("swipes")
      .select("id")
      .eq("swiper_id", target.id)
      .eq("swiped_id", currentUser.id)
      .eq("liked", true)
      .maybeSingle();

    if (mutual) {
      openMatchModal(target);
    }
  }

  await refreshBadges();
}

function rewindSwipe() {
  if (!lastPassedCandidate) return;
  candidateList.splice(currentCandidateIndex, 0, lastPassedCandidate);
  lastPassedCandidate = null;
  currentPhotoIndex = 0;
  renderCandidate();
}

/* Match Celebration Modal */
function openMatchModal(partner) {
  document.getElementById("matchModalSub").innerText = `You and ${partner.full_name} liked each other!`;
  document.getElementById("matchMyImg").src = myProfile?.photo_url || DEFAULT_AVATAR;
  document.getElementById("matchTheirImg").src = partner.photo_url || DEFAULT_AVATAR;

  const btn = document.getElementById("matchChatNowBtn");
  btn.onclick = () => {
    closeMatchModal();
    openChat(partner);
  };

  document.getElementById("matchModal").classList.add("open");
}

function closeMatchModal() {
  document.getElementById("matchModal").classList.remove("open");
}

/* Likes You Screen */
async function loadLikesYou() {
  showScreen("likesScreen");
  const listEl = document.getElementById("likesList");
  listEl.innerHTML = "<p class='sub'>Checking who liked your card...</p>";

  const { data: myLikes } = await db
    .from("swipes")
    .select("swiped_id")
    .eq("swiper_id", currentUser.id)
    .eq("liked", true);

  const { data: likedMe } = await db
    .from("swipes")
    .select("swiper_id")
    .eq("swiped_id", currentUser.id)
    .eq("liked", true);

  const myLikeIds = new Set((myLikes || []).map((x) => x.swiped_id));
  const pendingIds = (likedMe || []).map((x) => x.swiper_id).filter((id) => !myLikeIds.has(id));

  if (pendingIds.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><h3>No pending likes yet</h3><p>Keep swiping on Discover to get noticed!</p></div>`;
    return;
  }

  const { data: profiles } = await db.from("profiles").select("*").in("id", pendingIds);
  const grid = document.createElement("div");
  grid.className = "likes-grid";

  (profiles || []).forEach((person) => {
    const tile = document.createElement("div");
    tile.className = "like-tile";
    tile.innerHTML = `
      <img src="${person.photo_url || DEFAULT_AVATAR}" alt="${person.full_name}" />
      <div class="like-tile-info">
        <strong style="font-size:14px; display:block;">${person.full_name}, ${person.age}</strong>
        <span style="font-size:11px; color:#d1d5db;">${person.level} • ${person.hostel_area}</span>
        <button class="like-tile-btn">♥ Like Back</button>
      </div>`;
    tile.querySelector("button").onclick = async () => {
      await submitSwipe(true, person);
      await loadLikesYou();
    };
    grid.appendChild(tile);
  });

  listEl.innerHTML = "";
  listEl.appendChild(grid);
}

/* Matches & Chat */
async function loadMatches() {
  showScreen("matchesScreen");
  const listEl = document.getElementById("matchesList");
  listEl.innerHTML = "<p class='sub'>Loading matches...</p>";

  const { data: myLikes } = await db
    .from("swipes")
    .select("swiped_id")
    .eq("swiper_id", currentUser.id)
    .eq("liked", true);

  const { data: likedMe } = await db
    .from("swipes")
    .select("swiper_id")
    .eq("swiped_id", currentUser.id)
    .eq("liked", true);

  const myLikeIds = new Set((myLikes || []).map((x) => x.swiped_id));
  const mutualIds = (likedMe || []).map((x) => x.swiper_id).filter((id) => myLikeIds.has(id));

  if (mutualIds.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><h3>No matches yet</h3><p>Swipe right on Discover or check your Likes tab!</p></div>`;
    return;
  }

  const { data: matchedProfiles } = await db.from("profiles").select("*").in("id", mutualIds);
  listEl.innerHTML = "";

  (matchedProfiles || []).forEach((partner) => {
    const div = document.createElement("div");
    div.className = "match-item";
    div.innerHTML = `
      <img src="${partner.photo_url || DEFAULT_AVATAR}" class="match-avatar" alt="${partner.full_name}" />
      <div style="flex:1;">
        <strong style="font-size:15px;">${partner.full_name}, ${partner.age}</strong>
        <div style="font-size:12px; color:#9ca3af;">${partner.level} ${partner.department} • ${partner.hostel_area}</div>
      </div>
      <span style="color:var(--accent-2); font-size:18px;">›</span>`;
    div.onclick = () => openChat(partner);
    listEl.appendChild(div);
  });
}

async function openChat(partner) {
  if (chatInterval) clearInterval(chatInterval);
  activeChatPartner = partner;
  showScreen("chatScreen");

  document.getElementById("chatPartnerName").innerText = `${partner.full_name}, ${partner.age}`;
  document.getElementById("chatPartnerMeta").innerText = `${partner.level} ${partner.department} • ${partner.hostel_area}`;
  document.getElementById("chatPartnerAvatar").src = partner.photo_url || DEFAULT_AVATAR;

  const pill = document.getElementById("chatIcebreaker");
  pill.innerText = "✨ Writing a campus opener...";

  await fetchMessages();
  chatInterval = setInterval(fetchMessages, 3000);

  const vibes = (partner.interests || []).join(", ");
  const prompt = `Write ONE short, friendly, flirty-but-respectful first message (under 20 words, no quotes) for a dating app at Auchi Polytechnic Nigeria. Sender: ${myProfile.full_name} (${myProfile.level} ${myProfile.department}, lives in ${myProfile.hostel_area}). Receiver: ${partner.full_name} (${partner.level} ${partner.department}, lives in ${partner.hostel_area}, vibes: ${vibes}, bio: "${partner.bio || ""}").`;
  const aiLine = await askGemini(prompt);
  const finalStarter =
    aiLine || `Hey ${partner.full_name}! How's ${partner.department} treating you around ${partner.hostel_area}?`;

  if (activeChatPartner?.id === partner.id) {
    pill.innerText = `✨ Tap to use opener: "${finalStarter}"`;
    pill.dataset.msg = finalStarter;
  }
}

function useIcebreaker() {
  document.getElementById("chatInput").value =
    document.getElementById("chatIcebreaker").dataset.msg || "";
}

async function fetchMessages() {
  if (!activeChatPartner || !currentUser) return;

  const { data, error } = await db
    .from("messages")
    .select("*")
    .or(
      `and(sender_id.eq.${currentUser.id},receiver_id.eq.${activeChatPartner.id}),and(sender_id.eq.${activeChatPartner.id},receiver_id.eq.${currentUser.id})`
    )
    .order("created_at", { ascending: true });

  if (error) return;

  const chatBox = document.getElementById("chatBox");
  chatBox.innerHTML = "";

  (data || []).forEach((m) => {
    const div = document.createElement("div");
    div.className = `msg ${m.sender_id === currentUser.id ? "sent" : "received"}`;
    const timeStr = m.created_at
      ? new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    div.innerHTML = `${m.content}<span class="msg-time">${timeStr}</span>`;
    chatBox.appendChild(div);
  });

  chatBox.scrollTop = chatBox.scrollHeight;
}

async function sendMessage() {
  const input = document.getElementById("chatInput");
  const content = input.value.trim();
  if (!content || !activeChatPartner || !currentUser) return;

  const { error } = await db.from("messages").insert([
    {
      sender_id: currentUser.id,
      receiver_id: activeChatPartner.id,
      content
    }
  ]);

  if (error) return;

  input.value = "";
  await fetchMessages();
}
async function initSession() {
  try {
    const { data, error } = await db.auth.getSession();
    if (error) {
      console.error("Session check error:", error.message);
    }

    if (data?.session?.user) {
      currentUser = data.session.user;
      pendingPhoneNumber = data.session.user.user_metadata?.phone_number || null;
      await checkProfile();
    } else {
      currentUser = null;
      myProfile = null;
      const bottomNav = document.getElementById("bottomNav");
      if (bottomNav) bottomNav.style.display = "none";
      showScreen("authScreen");
    }
  } catch (err) {
    console.error("initSession failed:", err);
    showScreen("authScreen");
  }
}

db.auth.onAuthStateChange(async (event, session) => {
  if (event === "PASSWORD_RECOVERY") {
    document.getElementById("resetPasswordModal")?.classList.add("open");
    return;
  }

  if (session?.user) {
    currentUser = session.user;
    pendingPhoneNumber = session.user.user_metadata?.phone_number || null;
    if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
      await checkProfile();
    }
  } else if (event === "SIGNED_OUT") {
    currentUser = null;
    myProfile = null;
    const bottomNav = document.getElementById("bottomNav");
    if (bottomNav) bottomNav.style.display = "none";
    showScreen("authScreen");
  }
});

window.addEventListener("DOMContentLoaded", initSession);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(console.error);
}